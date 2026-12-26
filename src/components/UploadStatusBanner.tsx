import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Pause,
  Play,
  RefreshCw,
  UploadCloud,
  X,
} from 'lucide-react';
import { formatBytes } from '../services/api';
import {
  type ActiveUploadJob,
  backgroundUploadManager,
} from '../services/backgroundUploadManager';

export const UploadStatusBanner: React.FC = () => {
  const [jobs, setJobs] = useState<ActiveUploadJob[]>([]);

  useEffect(() => {
    return backgroundUploadManager.subscribe(setJobs);
  }, []);

  if (jobs.length === 0) return null;

  return (
    <div
      data-testid="upload-status-banner"
      className="fixed bottom-20 md:bottom-4 right-3 left-3 sm:left-auto sm:w-[360px] z-[60] space-y-2 pointer-events-none"
    >
      {jobs.slice(0, 3).map((job) => {
        const isActive = job.status === 'uploading' || job.status === 'publishing';
        const isPaused = job.status === 'paused';
        const isDone = job.status === 'completed';
        const isFailed = job.status === 'failed';
        const isCanceled = job.status === 'canceled';

        return (
          <div
            key={job.id}
            className="pointer-events-auto bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-2xl p-3.5 shadow-xl space-y-2"
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="mt-0.5 shrink-0">
                  {isDone ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  ) : isFailed ? (
                    <AlertCircle className="w-5 h-5 text-red-500" />
                  ) : (
                    <UploadCloud
                      className={`w-5 h-5 text-[#D95D24] ${isActive ? 'animate-pulse' : ''}`}
                    />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {job.fileName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {isDone
                      ? 'वीडियो सफलतापूर्वक प्रकाशित हो गया!'
                      : isFailed
                        ? 'अपलोड असफल रहा'
                        : isCanceled
                          ? 'अपलोड रद्द कर दिया गया'
                          : isPaused
                            ? `रोका गया · ${job.percent}%`
                            : job.status === 'publishing'
                              ? 'थंबनेल और पोस्ट सहेजी जा रही है...'
                              : `${job.percent}% · ${formatBytes(job.loadedBytes)} / ${formatBytes(job.totalBytes)}`}
                  </p>
                </div>
              </div>

              {(isDone || isFailed || isCanceled) && (
                <button
                  type="button"
                  onClick={() => backgroundUploadManager.dismissJob(job.id)}
                  aria-label="सूचना बंद करें"
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {(isActive || isPaused) && (
              <>
                <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${
                      isPaused
                        ? 'bg-amber-500'
                        : 'bg-gradient-to-r from-[#D95D24] to-[#146C53]'
                    }`}
                    style={{ width: `${Math.max(2, job.percent)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400 truncate tabular-nums">
                    {[job.speedLabel, job.etaLabel ? `शेष: ${job.etaLabel}` : '']
                      .filter(Boolean)
                      .join(' · ') || 'कृपया टैब बंद न करें'}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {job.status === 'uploading' && job.canPauseResume && (
                      <button
                        type="button"
                        onClick={() => backgroundUploadManager.pauseJob(job.id)}
                        className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1"
                      >
                        <Pause className="w-3 h-3" />
                        रोकें
                      </button>
                    )}
                    {isPaused && job.canPauseResume && (
                      <button
                        type="button"
                        onClick={() => backgroundUploadManager.resumeJob(job.id)}
                        className="px-2 py-1 rounded-lg bg-[#D95D24] text-white font-semibold inline-flex items-center gap-1"
                      >
                        <Play className="w-3 h-3" />
                        जारी रखें
                      </button>
                    )}
                    {job.status !== 'publishing' && (
                      <button
                        type="button"
                        onClick={() => backgroundUploadManager.cancelJob(job.id)}
                        className="px-2 py-1 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-300 font-semibold"
                      >
                        रद्द
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[10px] text-amber-700 dark:text-amber-300/90 leading-snug">
                  ब्राउज़र सुरक्षा सीमा: अपलोड पूरा होने तक यह टैब खुला रखें (आप ऐप के अन्य सेक्शन चला सकते हैं)।
                </p>
              </>
            )}

            {isFailed && job.error && (
              <p className="text-[11px] text-red-600 dark:text-red-300 leading-snug break-words">
                {job.error}
              </p>
            )}

            {(isFailed || isCanceled) && job.canRetry && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => backgroundUploadManager.retryJob(job.id)}
                  className="px-3 py-1.5 rounded-lg bg-[#D95D24] hover:bg-[#c2501c] text-white text-[11px] font-bold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  पुनः प्रयास करें
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
