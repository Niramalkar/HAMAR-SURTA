import { apiFetch, makeId, uploadPublicMediaWithProgress } from './api';
import { isFirebaseCloudMode } from './firebaseCloudBridge';
import {
  type UploadSessionRecord,
  type UploadTaskController,
  buildUploadFingerprint,
  extractVideoThumbnailBlob,
  formatUploadSpeedAndEta,
  hasDuplicateActiveSession,
  loadUploadSessions,
  normalizeVideoMimeType,
  removeUploadSession,
  saveUploadSession,
  validateLargeUploadSize,
} from '../utils/largeVideoUpload';
import { FIELD_LIMITS, type UserPublic } from '../types';
import { STORY_TTL_MS, type OptimisticStoryItem } from '../utils/storyEngine';

export interface ActiveUploadJob extends UploadSessionRecord {
  speedLabel?: string;
  etaLabel?: string;
  canPauseResume: boolean;
  canRetry: boolean;
}

export interface VideoPostUploadPayload {
  file: File;
  caption: string;
  album: string;
  chhattisgarhCategory: string;
  isCloudGallery: boolean;
  onPublished?: () => void;
}

export interface StoryUploadPayload {
  blob: Blob;
  filename: string;
  mediaType: 'photo' | 'video';
  caption: string;
  author: Pick<UserPublic, 'uid' | 'displayName' | 'avatarUrl'>;
  previewUrl: string;
  onPublished?: () => void;
}

type Listener = (jobs: ActiveUploadJob[]) => void;
type StoryListener = (items: OptimisticStoryItem[]) => void;

class BackgroundUploadManager {
  private jobs = new Map<string, ActiveUploadJob>();
  private controllers = new Map<string, UploadTaskController>();
  private payloads = new Map<string, VideoPostUploadPayload>();
  private listeners = new Set<Listener>();
  private optimisticStories = new Map<string, OptimisticStoryItem>();
  private storyPayloads = new Map<string, StoryUploadPayload>();
  private storyListeners = new Set<StoryListener>();
  private initialized = false;

  private ensureInit() {
    if (this.initialized) return;
    this.initialized = true;
    // Restore only lightweight session metadata from previous tab reloads as non-running entries
    const persisted = loadUploadSessions();
    for (const rec of persisted) {
      const wasActive =
        rec.status === 'queued' ||
        rec.status === 'uploading' ||
        rec.status === 'paused' ||
        rec.status === 'publishing';
      this.jobs.set(rec.id, {
        ...rec,
        status: wasActive ? 'failed' : rec.status,
        error: wasActive
          ? 'टैब बंद या रीलोड होने के कारण अपलोड रुक गया था। कृपया वीडियो दोबारा चुनकर अपलोड करें।'
          : rec.error,
        canPauseResume: false,
        canRetry: false,
      });
    }
  }

  subscribe(listener: Listener): () => void {
    this.ensureInit();
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): ActiveUploadJob[] {
    this.ensureInit();
    return Array.from(this.jobs.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  private emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => cb(snap));
  }

  private upsertJob(job: ActiveUploadJob, persist = true) {
    this.jobs.set(job.id, job);
    if (persist) {
      saveUploadSession({
        id: job.id,
        fingerprint: job.fingerprint,
        fileName: job.fileName,
        mimeType: job.mimeType,
        totalBytes: job.totalBytes,
        loadedBytes: job.loadedBytes,
        percent: job.percent,
        status: job.status,
        error: job.error,
        storagePath: job.storagePath,
        requiresFirebaseStorage: job.requiresFirebaseStorage,
        updatedAtMs: job.updatedAtMs,
      });
    }
    this.emit();
  }

  enqueueVideoPostUpload(payload: VideoPostUploadPayload): { ok: true; id: string } | { ok: false; error: string } {
    this.ensureInit();
    const { file } = payload;
    const normalizedMime = normalizeVideoMimeType(file.name, file.type);
    const sizeCheck = validateLargeUploadSize(file.size, normalizedMime, file.name);
    if (!sizeCheck.ok) {
      return { ok: false, error: sizeCheck.error };
    }

    const fingerprint = buildUploadFingerprint(file);
    if (hasDuplicateActiveSession(Array.from(this.jobs.values()), fingerprint)) {
      return {
        ok: false,
        error: 'यह वीडियो पहले से अपलोड हो रहा है। कृपया प्रोग्रेस बैनर में प्रतीक्षा करें।',
      };
    }

    const id = makeId('upl');
    const now = Date.now();
    const job: ActiveUploadJob = {
      id,
      fingerprint,
      fileName: file.name,
      mimeType: sizeCheck.normalizedMime,
      totalBytes: file.size,
      loadedBytes: 0,
      percent: 0,
      status: 'uploading',
      speedLabel: 'तैयारी हो रही है...',
      etaLabel: '',
      requiresFirebaseStorage: sizeCheck.requiresFirebaseStorage,
      updatedAtMs: now,
      canPauseResume: false,
      canRetry: false,
    };

    this.payloads.set(id, payload);
    this.upsertJob(job);
    void this.runJob(id);
    return { ok: true, id };
  }

  private async runJob(id: string) {
    const payload = this.payloads.get(id);
    const current = this.jobs.get(id);
    if (!payload || !current) return;

    const startedAt = Date.now();
    let canceledByUser = false;

    this.upsertJob({
      ...current,
      status: 'uploading',
      error: undefined,
      speedLabel: 'अपलोड शुरू हो रहा है...',
      etaLabel: '',
      canRetry: false,
      updatedAtMs: Date.now(),
    });

    try {
      // Step 1: Upload full original video directly (never reads full file into RAM via arrayBuffer)
      const uploaded = await uploadPublicMediaWithProgress(
        payload.file,
        payload.file.name,
        (pct, loaded, total) => {
          const latest = this.jobs.get(id);
          if (!latest || latest.status === 'canceled') return;
          const elapsed = Date.now() - startedAt;
          const { speedLabel, etaLabel } = formatUploadSpeedAndEta(loaded, total, elapsed);
          this.upsertJob(
            {
              ...latest,
              loadedBytes: loaded,
              totalBytes: total || payload.file.size,
              percent: pct,
              speedLabel,
              etaLabel,
              status: latest.status === 'paused' ? 'paused' : 'uploading',
              updatedAtMs: Date.now(),
            },
            pct % 10 === 0 || pct >= 99
          );
        },
        'media',
        {
          onTaskCreated: (controller) => {
            this.controllers.set(id, controller);
            const latest = this.jobs.get(id);
            if (latest) {
              this.upsertJob(
                {
                  ...latest,
                  canPauseResume: isFirebaseCloudMode(),
                },
                false
              );
            }
          },
          onStateChange: (state) => {
            const latest = this.jobs.get(id);
            if (!latest) return;
            if (state === 'canceled') {
              canceledByUser = true;
              this.upsertJob({
                ...latest,
                status: 'canceled',
                speedLabel: '',
                etaLabel: '',
                canPauseResume: false,
                canRetry: true,
                updatedAtMs: Date.now(),
              });
            } else if (state === 'paused') {
              this.upsertJob({
                ...latest,
                status: 'paused',
                speedLabel: 'रोका गया',
                etaLabel: '',
                updatedAtMs: Date.now(),
              });
            } else if (state === 'running' && latest.status !== 'publishing') {
              this.upsertJob({
                ...latest,
                status: 'uploading',
                updatedAtMs: Date.now(),
              });
            }
          },
        }
      );

      this.controllers.delete(id);

      const postStateCheck = this.jobs.get(id);
      if (canceledByUser || postStateCheck?.status === 'canceled') {
        return;
      }

      // Step 2: Optional lightweight poster thumbnail (non-blocking, zero full-file RAM load)
      let coverUrl = '';
      this.upsertJob({
        ...(this.jobs.get(id) || current),
        status: 'publishing',
        percent: 99,
        speedLabel: 'पोस्ट तैयार हो रही है...',
        etaLabel: '',
        canPauseResume: false,
        updatedAtMs: Date.now(),
      });

      try {
        const thumbBlob = await extractVideoThumbnailBlob(payload.file, 0.5, 640);
        if (thumbBlob) {
          const thumbRes = await uploadPublicMediaWithProgress(
            thumbBlob,
            `${payload.file.name.replace(/\.[^.]+$/, '')}_thumb.jpg`
          );
          coverUrl = thumbRes.url;
        }
      } catch {
        // Optional thumbnail failure must never block publishing the video
        coverUrl = '';
      }

      // Step 3: Safe publish order — ONLY create Firestore post AFTER video upload succeeded
      await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          mediaType: 'video',
          mediaUrl: uploaded.url,
          coverUrl,
          caption: payload.caption.trim().slice(0, FIELD_LIMITS.captionMax),
          album: payload.album,
          playlist: '',
          chhattisgarhCategory: payload.chhattisgarhCategory,
          isCloudGallery: payload.isCloudGallery,
          fileSizeBytes: uploaded.size || payload.file.size,
        }),
      });

      this.upsertJob({
        ...(this.jobs.get(id) || current),
        status: 'completed',
        percent: 100,
        loadedBytes: payload.file.size,
        speedLabel: 'प्रकाशित',
        etaLabel: '',
        canPauseResume: false,
        canRetry: false,
        updatedAtMs: Date.now(),
      });
      this.payloads.delete(id);
      payload.onPublished?.();
    } catch (err) {
      this.controllers.delete(id);
      const latest = this.jobs.get(id);
      if (canceledByUser || latest?.status === 'canceled') {
        return;
      }
      const message = err instanceof Error ? err.message : 'वीडियो अपलोड असफल रहा।';
      this.upsertJob({
        ...(latest || current),
        status: 'failed',
        error: message,
        speedLabel: '',
        etaLabel: '',
        canPauseResume: false,
        canRetry: this.payloads.has(id),
        updatedAtMs: Date.now(),
      });
    }
  }

  pauseJob(id: string) {
    const ctrl = this.controllers.get(id);
    if (!ctrl) return false;
    return ctrl.pause();
  }

  resumeJob(id: string) {
    const ctrl = this.controllers.get(id);
    if (!ctrl) return false;
    return ctrl.resume();
  }

  cancelJob(id: string) {
    const ctrl = this.controllers.get(id);
    if (ctrl) {
      ctrl.cancel();
      this.controllers.delete(id);
    }
    const latest = this.jobs.get(id);
    if (latest) {
      this.upsertJob({
        ...latest,
        status: 'canceled',
        speedLabel: '',
        etaLabel: '',
        canPauseResume: false,
        canRetry: this.payloads.has(id),
        updatedAtMs: Date.now(),
      });
    }
  }

  retryJob(id: string) {
    if (!this.payloads.has(id)) return false;
    void this.runJob(id);
    return true;
  }

  dismissJob(id: string) {
    this.controllers.delete(id);
    this.payloads.delete(id);
    this.jobs.delete(id);
    removeUploadSession(id);
    this.emit();
  }

  // ===== Optimistic Zero-Wait Story Uploads =====

  subscribeOptimisticStories(listener: StoryListener): () => void {
    this.storyListeners.add(listener);
    listener(this.getOptimisticStories());
    return () => {
      this.storyListeners.delete(listener);
    };
  }

  getOptimisticStories(): OptimisticStoryItem[] {
    return Array.from(this.optimisticStories.values()).sort(
      (a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0)
    );
  }

  private emitStories() {
    const snap = this.getOptimisticStories();
    this.storyListeners.forEach((cb) => cb(snap));
  }

  enqueueStoryUpload(payload: StoryUploadPayload): { ok: true; id: string } | { ok: false; error: string } {
    const sizeCheck = validateLargeUploadSize(
      payload.blob.size,
      payload.blob.type || (payload.mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
      payload.filename
    );
    if (!sizeCheck.ok) {
      return { ok: false, error: sizeCheck.error };
    }

    const id = makeId('opt_st');
    const now = Date.now();
    const optItem: OptimisticStoryItem = {
      id,
      authorId: payload.author.uid,
      authorName: payload.author.displayName || 'संगवारी',
      authorAvatar: payload.author.avatarUrl || '',
      mediaType: payload.mediaType,
      mediaUrl: payload.previewUrl,
      caption: payload.caption.trim().slice(0, FIELD_LIMITS.storyCaptionMax),
      createdAtMs: now,
      expiresAtMs: now + STORY_TTL_MS,
      isOptimistic: true,
      uploadStatus: 'uploading',
      uploadPct: 2,
      uploadJobId: id,
      isLargeVideo: payload.mediaType === 'video' && payload.blob.size > 15 * 1024 * 1024,
    };

    this.storyPayloads.set(id, payload);
    this.optimisticStories.set(id, optItem);
    this.emitStories();

    // Also track large video stories in the docked background progress banner
    if (optItem.isLargeVideo) {
      this.upsertJob(
        {
          id,
          fingerprint: `story::${payload.filename}::${payload.blob.size}`,
          fileName: `स्टोरी: ${payload.filename}`,
          mimeType: sizeCheck.normalizedMime,
          totalBytes: payload.blob.size,
          loadedBytes: 0,
          percent: 2,
          status: 'uploading',
          speedLabel: 'बैकग्राउंड में प्रोसेस/अपलोड हो रहा है...',
          etaLabel: '',
          requiresFirebaseStorage: sizeCheck.requiresFirebaseStorage,
          updatedAtMs: now,
          canPauseResume: false,
          canRetry: false,
        },
        false
      );
    }

    void this.runStoryUpload(id);
    return { ok: true, id };
  }

  private async runStoryUpload(id: string) {
    const payload = this.storyPayloads.get(id);
    const current = this.optimisticStories.get(id);
    if (!payload || !current) return;

    const startedAt = Date.now();
    this.optimisticStories.set(id, {
      ...current,
      uploadStatus: 'uploading',
      uploadPct: 4,
      uploadError: undefined,
    });
    this.emitStories();

    try {
      const uploaded = await uploadPublicMediaWithProgress(
        payload.blob,
        payload.filename,
        (pct, loaded, total) => {
          const latest = this.optimisticStories.get(id);
          if (latest) {
            this.optimisticStories.set(id, { ...latest, uploadPct: pct, uploadStatus: 'uploading' });
            this.emitStories();
          }
          if (current.isLargeVideo && this.jobs.has(id)) {
            const job = this.jobs.get(id)!;
            const { speedLabel, etaLabel } = formatUploadSpeedAndEta(
              loaded,
              total || payload.blob.size,
              Date.now() - startedAt
            );
            this.upsertJob(
              {
                ...job,
                loadedBytes: loaded,
                totalBytes: total || payload.blob.size,
                percent: pct,
                status: 'uploading',
                speedLabel,
                etaLabel,
                updatedAtMs: Date.now(),
              },
              false
            );
          }
        },
        'media',
        {
          onTaskCreated: (ctrl) => {
            this.controllers.set(id, ctrl);
            if (current.isLargeVideo && this.jobs.has(id)) {
              const job = this.jobs.get(id)!;
              this.upsertJob(
                { ...job, canPauseResume: isFirebaseCloudMode() },
                false
              );
            }
          },
        }
      );

      this.controllers.delete(id);
      const latestBeforePost = this.optimisticStories.get(id);
      if (latestBeforePost) {
        this.optimisticStories.set(id, {
          ...latestBeforePost,
          uploadPct: 98,
          uploadStatus: 'publishing',
        });
        this.emitStories();
      }

      await apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({
          mediaType: payload.mediaType,
          mediaUrl: uploaded.url,
          caption: payload.caption.trim().slice(0, FIELD_LIMITS.storyCaptionMax),
        }),
      });

      if (current.isLargeVideo && this.jobs.has(id)) {
        const job = this.jobs.get(id)!;
        this.upsertJob(
          {
            ...job,
            status: 'completed',
            percent: 100,
            loadedBytes: payload.blob.size,
            speedLabel: 'स्टोरी प्रकाशित',
            etaLabel: '',
            canPauseResume: false,
            canRetry: false,
            updatedAtMs: Date.now(),
          },
          false
        );
      }

      // Refresh real stories first, then drop optimistic item cleanly so there is ZERO flicker
      payload.onPublished?.();
      window.setTimeout(() => {
        this.optimisticStories.delete(id);
        this.storyPayloads.delete(id);
        if (payload.previewUrl.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(payload.previewUrl);
          } catch {
            // Ignore revoke errors
          }
        }
        this.emitStories();
      }, 1200);
    } catch (err) {
      this.controllers.delete(id);
      const message = err instanceof Error ? err.message : 'स्टोरी अपलोड असफल रहा।';
      const latest = this.optimisticStories.get(id);
      if (latest) {
        this.optimisticStories.set(id, {
          ...latest,
          uploadStatus: 'failed',
          uploadError: message,
        });
        this.emitStories();
      }
      if (current.isLargeVideo && this.jobs.has(id)) {
        const job = this.jobs.get(id)!;
        this.upsertJob(
          {
            ...job,
            status: 'failed',
            error: message,
            speedLabel: '',
            etaLabel: '',
            canPauseResume: false,
            canRetry: true,
            updatedAtMs: Date.now(),
          },
          false
        );
      }
    }
  }

  retryStoryUpload(id: string): boolean {
    if (!this.storyPayloads.has(id)) return false;
    void this.runStoryUpload(id);
    return true;
  }

  dismissStoryUpload(id: string) {
    const ctrl = this.controllers.get(id);
    if (ctrl) {
      ctrl.cancel();
      this.controllers.delete(id);
    }
    const payload = this.storyPayloads.get(id);
    if (payload?.previewUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(payload.previewUrl);
      } catch {
        // Ignore revoke errors
      }
    }
    this.storyPayloads.delete(id);
    this.optimisticStories.delete(id);
    if (this.jobs.has(id)) {
      this.jobs.delete(id);
      this.emit();
    }
    this.emitStories();
  }
}

export const backgroundUploadManager = new BackgroundUploadManager();
