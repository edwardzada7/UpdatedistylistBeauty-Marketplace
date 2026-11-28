import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Heart,
  MessageCircle,
  Bookmark,
  Plus,
  RefreshCcw,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Sparkles,
  Image as ImageIcon,
  MoreVertical,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { feedAPI } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";
import BottomNavigation, { BottomNavSpacer } from "@/components/BottomNavigation";
import ReportButton from "@/components/ReportButton";
import LoadingSpinner from "@/components/LoadingSpinner";
import PostComposerModal from "@/components/PostComposerModal";
import { timeAgoShort } from "@/utils/timeAgo";
import PersonAvatar, { PersonVerified } from "@/components/PersonAvatar";
import { avatarOf } from "@/utils/profile";
import { usePerson } from "@/services/peopleApi";
import PostComments from "@/components/PostComments";
import { getSavedPostIds, toggleSavedPost } from "@/utils/savedPosts";
import ProBadge from "@/components/ProBadge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const PAGE_SIZE = 20;

/**
 * FeedScreen — Phase 4 Social Feed Lite.
 *
 * - Public discovery feed (newest first).
 * - Providers see a "+ New post" FAB.
 * - Anyone authenticated can like/unlike a post.
 * - Tapping a post avatar navigates to the provider profile.
 */
export default function FeedScreen() {
  const navigate = useNavigate();
  const { userData, isProvider } = useAuth();
  const authId = userData?.auth_id;

  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [current, setCurrent] = useState(0);
  const pagerRef = useRef(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [savedIds, setSavedIds] = useState(getSavedPostIds);
  const [sponsoredPosts, setSponsoredPosts] = useState([]);

  useEffect(() => {
    let cancelled = false;
    feedAPI
      .sponsored(authId, 3)
      .then((r) => !cancelled && setSponsoredPosts(r.data?.posts || []))
      .catch(() => !cancelled && setSponsoredPosts([]));
    return () => {
      cancelled = true;
    };
  }, [authId]);

  const load = useCallback(async (opts = {}) => {
    const { append = false } = opts;
    try {
      if (append) {
        setLoadingMore(true);
      } else {
        setRefreshing(true);
      }
      const offset = append ? posts.length : 0;
      const res = await feedAPI.list(authId, PAGE_SIZE, offset);
      const items = res.data?.posts || [];
      setPosts((prev) => (append ? [...prev, ...items] : items));
      const total = res.data?.total ?? items.length;
      setHasMore((append ? posts.length : 0) + items.length < total);
    } catch (e) {
      const msg = e?.response?.data?.detail || e?.message;
      if (e?.response?.status === 503) {
        toast.error("Feed not enabled — run phase4_social_feed.sql migration");
      } else {
        toast.error(typeof msg === "string" ? msg : "Failed to load feed");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
    // posts intentionally excluded — we capture offset via the closure ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authId]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authId]);

  const handleSaveToggle = (post) => {
    const nowSaved = toggleSavedPost(post.id);
    setSavedIds(getSavedPostIds());
    toast.success(nowSaved ? "Saved to your device" : "Removed from saved");
  };

  const visiblePosts = savedOnly ? posts.filter((p) => savedIds.includes(String(p.id))) : posts;
  const go = (delta) => {
    setCurrent((c) => Math.max(0, Math.min(visiblePosts.length - 1, c + delta)));
    try { window.scrollTo({ top: 0 }); } catch (_) { /* ignore */ }
  };
  // Load the next page when the reader gets near the end
  useEffect(() => {
    if (hasMore && !loadingMore && visiblePosts.length > 0 && current >= visiblePosts.length - 2) load({ append: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, visiblePosts.length]);
  // Keyboard arrows
  useEffect(() => {
    const onKey = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || "")) return;
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visiblePosts.length]);

  const handleCreated = (post) => {
    if (!post) return;
    setPosts((prev) => [post, ...prev]);
  };

  const handleLikeToggle = async (post) => {
    if (!authId) {
      toast.error("Please sign in to like posts.");
      return;
    }
    // Optimistic
    const willLike = !post.liked_by_me;
    if (post.sponsored) {
      setSponsoredPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, liked_by_me: willLike, likes_count: Math.max(0, (p.likes_count || 0) + (willLike ? 1 : -1)) } : p))
      );
    }
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? {
              ...p,
              liked_by_me: willLike,
              likes_count: Math.max(0, (p.likes_count || 0) + (willLike ? 1 : -1)),
            }
          : p
      )
    );
    try {
      if (willLike) {
        await feedAPI.like(post.id, authId);
      } else {
        await feedAPI.unlike(post.id, authId);
      }
    } catch (e) {
      // Revert on failure
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? {
                ...p,
                liked_by_me: post.liked_by_me,
                likes_count: post.likes_count,
              }
            : p
        )
      );
      const msg = e?.response?.data?.detail || "Could not update like";
      toast.error(typeof msg === "string" ? msg : "Could not update like");
    }
  };

  const handleDelete = async (post) => {
    if (!authId) return;
    if (post.provider_auth_id !== authId) return;
    const ok = window.confirm("Delete this post? This cannot be undone.");
    if (!ok) return;
    try {
      await feedAPI.remove(post.id, authId, false);
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      toast.success("Post deleted");
    } catch (e) {
      toast.error("Failed to delete post");
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-pink-50 via-purple-50 to-indigo-50">
      {/* Header */}
      <header className="bg-white shadow-sm border-b sticky top-0 z-10">
        <div className="container mx-auto px-4 py-3 flex items-center justify-between max-w-2xl">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => navigate(-1)}
              data-testid="feed-back-btn"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-pink-500" /> Discovery
            </h1>
          </div>
          <Button
            variant={savedOnly ? "default" : "ghost"}
            size="icon"
            onClick={() => setSavedOnly((v) => !v)}
            aria-label={savedOnly ? "Show all posts" : "Show saved posts"}
            data-testid="feed-saved-filter"
          >
            <Bookmark className={`h-5 w-5 ${savedOnly ? "fill-current" : ""}`} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => load()}
            disabled={refreshing}
            data-testid="feed-refresh-btn"
          >
            <RefreshCcw className={`h-5 w-5 ${refreshing ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </header>

      <div className="container mx-auto px-4 py-4 max-w-2xl">
        {loading ? (
          <LoadingSpinner message="Loading feed..." />
        ) : savedOnly && visiblePosts.length === 0 ? (
          <p className="text-center text-gray-500 py-16">You haven't saved any posts yet. Tap the bookmark on a post to keep it.</p>
        ) : posts.length === 0 ? (
          <EmptyFeed isProvider={isProvider} onCreate={() => setComposerOpen(true)} />
        ) : (
          <div className="relative" data-testid="feed-pager">
            {(() => {
              const total = visiblePosts.length;
              const idx = Math.min(current, total - 1);
              const post = visiblePosts[idx];
              const slot = idx === 1 ? 0 : idx > 1 && (idx - 1) % 5 === 0 ? (idx - 1) / 5 : -1;
              const ad = !savedOnly && slot >= 0 ? sponsoredPosts.find((sp, k) => k === slot && !visiblePosts.some((p) => p.id === sp.id)) : null;
              return (
                <>
                  <div ref={pagerRef} className="max-h-[calc(100dvh-11rem)] overflow-y-auto overscroll-contain space-y-3 px-1" key={post.id}>
                    {ad && (
                      <div data-testid="sponsored-post">
                        <span className="inline-block mb-1 text-[10px] uppercase tracking-wide bg-gray-100 text-gray-500 rounded px-1.5 py-0.5">Sponsored</span>
                        <PostCard
                          post={ad}
                          viewerAuthId={authId}
                          saved={savedIds.includes(String(ad.id))}
                          onSaveToggle={() => handleSaveToggle(ad)}
                          onLikeToggle={() => handleLikeToggle(ad)}
                          onDelete={() => handleDelete(ad)}
                          onOpenProvider={() => ad.provider?.id && navigate(`/user/providers/${ad.provider.id}`)}
                        />
                      </div>
                    )}
                    <PostCard
                      post={post}
                      onPrev={idx > 0 ? () => go(-1) : null}
                      onNext={idx < total - 1 || hasMore ? () => go(1) : null}
                      viewerAuthId={authId}
                      saved={savedIds.includes(String(post.id))}
                      onSaveToggle={() => handleSaveToggle(post)}
                      onLikeToggle={() => handleLikeToggle(post)}
                      onDelete={() => handleDelete(post)}
                      onOpenProvider={() => {
                        if (post.provider?.id) {
                          navigate(`/user/providers/${post.provider.id}`);
                        }
                      }}
                    />
                  </div>
                  <div className="mt-2 h-1 rounded-full bg-gray-200 overflow-hidden" data-testid="feed-progress" aria-hidden="true">
                    <div className="h-full bg-purple-600 transition-all" style={{ width: `${((idx + 1) / (total + (hasMore ? 1 : 0))) * 100}%` }} />
                  </div>
                  <p className="text-center text-xs text-gray-400 mt-1" data-testid="feed-counter">{idx + 1} of {total}{hasMore ? "+" : ""}</p>
                </>
              );
            })()}
          </div>
        )}
      </div>

      {/* Floating compose button (providers only) */}
      {isProvider && (
        <button
          type="button"
          onClick={() => setComposerOpen(true)}
          className="fixed bottom-24 right-5 h-14 w-14 rounded-full bg-gradient-to-br from-pink-500 to-purple-600 text-white shadow-lg hover:scale-105 active:scale-95 transition flex items-center justify-center z-20"
          aria-label="New post"
          data-testid="feed-new-post-fab"
        >
          <Plus className="h-6 w-6" />
        </button>
      )}

      <PostComposerModal
        open={composerOpen}
        onOpenChange={setComposerOpen}
        authId={authId}
        onCreated={handleCreated}
      />

      <BottomNavSpacer />
      <BottomNavigation />
    </div>
  );
}

function EmptyFeed({ isProvider, onCreate }) {
  return (
    <Card>
      <CardContent className="py-12 text-center">
        <ImageIcon className="h-12 w-12 mx-auto text-gray-300 mb-3" />
        <h3 className="text-lg font-semibold text-gray-900 mb-1">
          No posts yet
        </h3>
        <p className="text-sm text-gray-500 max-w-xs mx-auto">
          {isProvider
            ? "Share your work to attract more bookings. Tap the + button to create your first post."
            : "Check back soon — providers will start sharing their work here."}
        </p>
        {isProvider && (
          <Button className="mt-4" onClick={onCreate} data-testid="feed-empty-create">
            <Plus className="h-4 w-4 mr-1" /> New post
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * PostCard - exported separately so HomeScreen preview can reuse it if needed.
 */
export function PostCard({
  post,
  viewerAuthId,
  onLikeToggle,
  onDelete,
  onOpenProvider,
  compact = false,
  saved = false,
  onSaveToggle,
  onPrev = null,
  onNext = null,
}) {
  const navigate = useNavigate();
  const isOwner = viewerAuthId && post.provider_auth_id === viewerAuthId;
  const person = usePerson(post.provider?.auth_id || post.provider_auth_id, post.provider?.id);
  const apiName = post.provider?.display_name;
  const display =
    (apiName && apiName !== "Provider" ? apiName : null) || post.provider?.name || person?.name || "Provider";
  const [showComments, setShowComments] = useState(false);
  const [commentCount, setCommentCount] = useState(post.comments_count || 0);
  const subtitle = [
    post.provider?.city,
    post.provider?.provider_type === "business" ? "Salon" : null,
  ]
    .filter(Boolean)
    .join(" • ");

  return (
    <Card className="overflow-hidden" data-testid={`post-card-${post.id}`}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3">
        <button
          type="button"
          onClick={onOpenProvider}
          className="flex items-center gap-3 text-left hover:opacity-90"
          data-testid={`post-open-provider-${post.id}`}
        >
          <PersonAvatar
            authId={post.provider?.auth_id || post.provider_auth_id}
            id={post.provider?.id}
            src={avatarOf(post.provider)}
            name={display}
            size={40}
          />
          <div>
            <p className="font-semibold text-sm text-gray-900 leading-tight flex items-center gap-1">
              {display}
              <PersonVerified authId={post.provider?.auth_id || post.provider_auth_id} id={post.provider?.id} verified={post.provider?.is_verified} size={15} />
              <ProBadge pro={post.provider?.is_pro} />
            </p>
            {subtitle && (
              <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                <MapPin className="h-3 w-3" />
                {subtitle}
              </p>
            )}
          </div>
        </button>

        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-400">
            {timeAgoShort(post.created_at)}
          </span>
          {isOwner && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="p-1 rounded hover:bg-gray-100"
                  aria-label="Post actions"
                  data-testid={`post-actions-${post.id}`}
                >
                  <MoreVertical className="h-4 w-4 text-gray-500" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  className="text-red-600 focus:text-red-700"
                  onClick={onDelete}
                  data-testid={`post-delete-${post.id}`}
                >
                  <Trash2 className="h-4 w-4 mr-2" /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* Image (left half = previous post, right half = next post) */}
      <div className="bg-gray-100 relative">
        {(onPrev || onNext) && !post.video_url && (
          <>
            <button type="button" aria-label="Previous post" data-testid="feed-tap-prev" disabled={!onPrev} onClick={onPrev || undefined}
              className="absolute left-0 top-0 bottom-0 w-1/3 z-10 flex items-center justify-start pl-2 focus:outline-none">
              {onPrev && <span className="bg-black/35 text-white rounded-full p-1"><ChevronLeft className="h-5 w-5" /></span>}
            </button>
            <button type="button" aria-label="Next post" data-testid="feed-tap-next" disabled={!onNext} onClick={onNext || undefined}
              className="absolute right-0 top-0 bottom-0 w-1/3 z-10 flex items-center justify-end pr-2 focus:outline-none">
              {onNext && <span className="bg-black/35 text-white rounded-full p-1"><ChevronRight className="h-5 w-5" /></span>}
            </button>
          </>
        )}
        {post.video_url ? (
          <video
            src={post.video_url}
            controls
            playsInline
            preload="metadata"
            className={`w-full bg-black ${compact ? "max-h-64" : "max-h-[520px]"}`}
          />
        ) : (
          (() => {
            const images = Array.isArray(post.image_urls) && post.image_urls.length ? post.image_urls : post.image_url ? [post.image_url] : [];
            if (images.length <= 1) {
              return images[0] ? (
                <img src={images[0]} alt={post.caption || "Post"} className={`w-full object-cover ${compact ? "max-h-64" : "max-h-[520px]"}`} loading="lazy" />
              ) : null;
            }
            return (
              <div className="flex overflow-x-auto snap-x snap-mandatory" data-testid={`post-gallery-${post.id}`}>
                {images.map((src, i) => (
                  <img key={src + i} src={src} alt={`${post.caption || "Post"} ${i + 1} of ${images.length}`} className={`w-full flex-shrink-0 snap-center object-cover ${compact ? "max-h-64" : "max-h-[520px]"}`} loading="lazy" />
                ))}
              </div>
            );
          })()
        )}
      </div>

      {/* Footer */}
      <CardContent className="p-4 space-y-2">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onLikeToggle}
            className={`flex items-center gap-1.5 transition ${
              post.liked_by_me ? "text-pink-600" : "text-gray-600 hover:text-pink-600"
            }`}
            data-testid={`post-like-${post.id}`}
            aria-label={post.liked_by_me ? "Unlike" : "Like"}
          >
            <Heart
              className={`h-5 w-5 ${post.liked_by_me ? "fill-pink-600" : ""}`}
            />
            <span className="text-sm font-medium">{post.likes_count || 0}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowComments((v) => !v)}
            className={`flex items-center gap-1.5 transition ${showComments ? "text-purple-600" : "text-gray-600 hover:text-purple-600"}`}
            data-testid={`post-comment-btn-${post.id}`}
            aria-label="Comments"
          >
            <MessageCircle className="h-5 w-5" />
            <span className="text-sm font-medium">{commentCount}</span>
          </button>
          {onSaveToggle && (
            <button
              type="button"
              onClick={onSaveToggle}
              className={`transition ${saved ? "text-purple-600" : "text-gray-600 hover:text-purple-600"}`}
              data-testid={`post-save-${post.id}`}
              aria-label={saved ? "Remove from saved" : "Save post"}
            >
              <Bookmark className={`h-5 w-5 ${saved ? "fill-purple-600" : ""}`} />
            </button>
          )}
          {/* Phase 8 - report this post */}
          {!isOwner && (
            <div className="ml-auto">
              <ReportButton targetType="post" targetId={post.id} compact />
            </div>
          )}
        </div>
        {showComments && <PostComments postId={post.id} authId={viewerAuthId} onCountChange={setCommentCount} />}
        {post.caption && (
          <p className="text-sm text-gray-800 whitespace-pre-wrap">
            <span className="font-semibold mr-1">{display}</span>
            {post.caption}
          </p>
        )}
        {post.event_id && (
          <Button size="sm" className="w-full" onClick={() => navigate(`/events/${post.event_id}`)} data-testid={`feed-event-link-${post.id}`}>
            View event &amp; get tickets
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
