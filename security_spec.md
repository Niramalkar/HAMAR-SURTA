# Security Specification — हमर सुरता (HAMAR SURTA)

## 1. Data Invariants
1. **PII Isolation**: Email and phone numbers live strictly in `users_private/{uid}` and are never stored in `users_public/{uid}`. Only the owner (`uid == request.auth.uid`) or a verified admin can read `users_private/{uid}`.
2. **Identity Integrity**: Every user-created resource (`posts`, `stories`, `private_media`, `comments`, `likes`, `follows`, `friend_requests`, `reports`, `notifications`, `playlists`) enforces `authorId`/`ownerId`/`followerId`/`fromUid`/`reporterId`/`actorId == request.auth.uid` on creation.
3. **RBAC Escalation Prevention**: Users cannot write to `admins/{uid}` or modify `isApproved` / `isBlocked` on `users_public/{uid}`.
4. **Master Gate & Orphan Prevention**: Post likes and comments require `exists(/databases/$(database)/documents/posts/$(postId))`, and story views/reactions require `exists(/databases/$(database)/documents/stories/$(storyId))`.
5. **Private Gallery Isolation**: `private_media/{mediaId}` reads and list queries are restricted strictly to `ownerId == request.auth.uid`, UIDs explicitly listed in `allowedViewerUids`, or `isAdmin()`.
6. **Terminal State Locking**: Once a `friend_requests/{requestId}` reaches `accepted` or `rejected`, or `reports/{reportId}` reaches `resolved` or `dismissed`, non-admins cannot re-open or mutate status.
7. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must match `request.time`.
8. **Admitter Settings Isolation**: Only verified admins (`isAdmin()`) may create, update, or delete `/app_settings/{settingId}` documents.
9. **Member Permission Immutability**: Non-admin members cannot alter `isApproved`, `isBlocked`, `blockedReason`, or `permissions` on `users_public/{uid}`.
10. **Chunked Cloud Media Parent Gate**: Reads and writes to `/cloud_media/{mediaId}/chunks/{chunkId}` require parent `/cloud_media/{mediaId}` existence, enforce `isPrivate` / `allowedViewerUids` access checks, and bind `ownerId == request.auth.uid` on creation.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Ghost Field Shadow Create (`users_public`)**: Including extra `role: "admin"` field on profile creation -> Rejected by `keys().hasOnly(...)`.
2. **Self-Privilege Escalation (`admins/{uid}`)**: Authenticated non-admin trying to create own admin doc -> Rejected by `isAdmin()`.
3. **Unverified Email Spoofing**: Request with `email: "gangberrt@gmail.com"` and `email_verified: false` -> Rejected by `email_verified == true`.
4. **PII Scraping (`users_private`)**: Non-owner attempting `get` or `list` on another user's `users_private/{otherUid}` -> Rejected by `uid == request.auth.uid || isAdmin()`.
5. **Identity Spoofing (`posts`)**: Creating a post with `authorId: "someone_else"` -> Rejected by `incoming().authorId == request.auth.uid`.
6. **Counter Tampering (`posts`)**: Updating `likesCount` by `+100` in a single write -> Rejected by delta `+-1` check.
7. **ID Poisoning (`posts/{longJunkId}`)**: Document ID longer than 128 chars or containing `$` / spaces -> Rejected by `isValidId()`.
8. **Private Gallery Leak (`private_media`)**: Non-owner, non-allowed user listing or getting `private_media` -> Rejected by `existing().ownerId == request.auth.uid || request.auth.uid in existing().allowedViewerUids`.
9. **Terminal State Bypass (`friend_requests`)**: Changing `status` from `rejected` back to `accepted` -> Rejected by `existing().status == 'pending'`.
10. **Orphaned Comment (`posts/nonexistent/comments/c1`)**: Creating comment when parent post does not exist -> Rejected by `exists(/databases/$(database)/documents/posts/$(postId))`.
11. **Backdated Timestamp (`posts`)**: Creating post with `createdAt` set to 2020 -> Rejected by `incoming().createdAt == request.time`.
12. **Moderator Bypass (`reports`)**: Normal user attempting to mark a `reports/{id}` as `dismissed` -> Rejected by `allow update: if isAdmin() ...`.
