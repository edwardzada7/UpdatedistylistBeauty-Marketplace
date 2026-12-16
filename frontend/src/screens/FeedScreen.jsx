import { useRef, useCallback, useEffect, useState } from "react";
import FeedReelBackground from "@/components/FeedReelBackground";
import ReelFrame from "@/components/ReelFrame";
import { useNavigate, useParams } from "react-router-dom";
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
import Footer from "@/components/Footer";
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
/** Swipeable photos with a "1/3" counter and dots so people can tell there is more to see. */
function PostGallery({ post, images, compact }) {
  const [i, setI] = useState(0);
  return (
    <div className="relative" data-testid={`post-gallery-${post.id}`}>
      <div
        className="flex overflow-x-auto snap-x snap-mandatory"
        onScroll={(e) => {
          const w = e.currentTarget.clientWidth || 1;
          setI(Math.round(e.currentTarget.scrollLeft / w));
        }}
      >
        {images.map((src, n) => (
          <img key={src + n} src={src} alt={`${post.caption || "Post"} ${n + 1} of ${images.length}`} className={`w-full flex-shrink-0 snap-center object-cover ${compact ? "max-h-64" : "max-h-[520px]"}`} loading="lazy" />
        ))}
      </div>
      <span className="absolute right-3 top-3 rounded-full bg-black/55 px-2.5 py-0.5 text-xs font-bold text-white" data-testid="post-gallery-count">{i + 1}/{images.length}</span>
      <div className="pointer-events-none absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5 rounded-full bg-black/35 px-2 py-1">
        {images.map((_, n) => (
          <span key={n} className={`h-1.5 w-1.5 rounded-full ${n === i ? "bg-white" : "bg-white/45"}`} />
        ))}
      </div>
    </div>
  );
}

export default function FeedScreen() {
  const navigate = useNavigate();
  const { postId } = useParams();
  const { userData, isProvider } = useAuth();
  const authId = userData?.auth_id;
  const [sharedPost, setSharedPost] = useState(null);

  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const postsRef = useRef([]);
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
      const offset = append ? postsRef.current.length : 0;
      const res = await feedAPI.list(authId, PAGE_SIZE, offset);
      const items = res.data?.posts || [];
      const known = new Set(append ? postsRef.current.map((p) => String(p.id)) : []);
      const fresh = items.filter((p) => !known.has(String(p.id)));
      const merged = append ? [...postsRef.current, ...fresh] : items;
      postsRef.current = merged;
      setPosts(merged);
      const total = res.data?.total;
      // More posts only if this page was full, something new arrived, and we have not reached the total.
      setHasMore(items.length >= PAGE_SIZE && (append ? fresh.length > 0 : true) && (total == null || merged.length < total));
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

  // Opened from a shared link (/feed/<id>): fetch that exact post, pin it to the top and scroll to it.
  useEffect(() => {
    if (!postId) { setSharedPost(null); return undefined; }
    let cancelled = false;
    feedAPI.get(postId, authId)
      .then((r) => { if (!cancelled) setSharedPost(r.data); })
      .catch(() => { if (!cancelled) toast.error("This post is no longer available"); });
    return () => { cancelled = true; };
  }, [postId, authId]);

  useEffect(() => {
    if (!sharedPost) return;
    if (!posts.some((p) => String(p.id) === String(sharedPost.id))) {
      setPosts((prev) => [sharedPost, ...prev]);
      return;
    }
    const t = setTimeout(() => document.getElementById("shared-post")?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" }), 150);
    return () => clearTimeout(t);
  }, [sharedPost, posts]);

  const handleSaveToggle = (post) => {
    const nowSaved = toggleSavedPost(post.id);
    setSavedIds(getSavedPostIds());
    toast.success(nowSaved ? "Saved to your device" : "Removed from saved");
  };

  const ordered = sharedPost
    ? [...posts.filter((p) => String(p.id) === String(sharedPost.id)), ...posts.filter((p) => String(p.id) !== String(sharedPost.id))]
    : posts;
  const visiblePosts = savedOnly ? ordered.filter((p) => savedIds.includes(String(p.id))) : ordered;

  const handleCreated = (post) => {
    if (!post) return;
    postsRef.current = [post, ...postsRef.current];
    setPosts((prev) => [post, ...prev]);
    // Show it straight away, then re-read the feed so the list matches the server exactly.
    window.scrollTo({ top: 0, behavior: "smooth" });
    load().catch?.(() => {});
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
      postsRef.current = postsRef.current.filter((p) => p.id !== post.id);
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      toast.success("Post deleted");
    } catch (e) {
      toast.error("Failed to delete post");
    }
  };

  // The feed is a film strip: one post per frame, swipe sideways between frames.
  const stripRef = useRef(null);
  const [frameIdx, setFrameIdx] = useState(0);
  const frameStep = () => {
    const first = stripRef.current?.querySelector("[data-frame]");
    return first ? first.offsetWidth + 12 : 0;
  };
  const onStripScroll = () => {
    const step = frameStep();
    if (step) setFrameIdx(Math.round(stripRef.current.scrollLeft / step));
  };
  const goFrame = (dir) => stripRef.current?.scrollBy({ left: dir * frameStep(), behavior: "smooth" });
  useEffect(() => {
    // Keep the reel rolling: fetch the next page when the viewer is near the end.
    if (hasMore && !loadingMore && !savedOnly && frameIdx >= visiblePosts.length - 3) load({ append: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameIdx, hasMore]);
  const frames = [];
  visiblePosts.forEach((post, index) => {
    // A boosted post after the 2nd post, then after every 5th one
    const slot = index === 1 ? 0 : index > 1 && (index - 1) % 5 === 0 ? (index - 1) / 5 : -1;
    const ad = !savedOnly && slot >= 0 ? sponsoredPosts.find((sp, k) => k === slot && !visiblePosts.some((p) => p.id === sp.id)) : null;
    if (ad) frames.push({ key: `ad-${ad.id}`, post: ad, ad: true });
    frames.push({ key: post.id, post, shared: !!sharedPost && String(post.id) === String(sharedPost.id) });
  });

  return (
    <div className="min-h-screen relative isolate bg-white">
      {/* Clear balloon backdrop with only a light tint; post cards stay solid white */}
      <FeedReelBackground />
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

      <div className="container mx-auto px-1.5 sm:px-4 py-4 max-w-2xl">
        {loading ? (
          <LoadingSpinner message="Loading feed..." />
        ) : savedOnly && visiblePosts.length === 0 ? (
          <p className="text-center text-gray-500 py-16">You haven't saved any posts yet. Tap the bookmark on a post to keep it.</p>
        ) : posts.length === 0 ? (
          <EmptyFeed isProvider={isProvider} onCreate={() => setComposerOpen(true)} />
        ) : (
          <div className="relative" data-testid="feed-reel-strip">
            <div
              ref={stripRef}
              onScroll={onStripScroll}
              className="flex gap-3 overflow-x-auto snap-x snap-mandatory pb-3 px-[6%] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              style={{ scrollPaddingInline: "6%" }}
            >
              {frames.map((f) => (
                <div
                  key={f.key}
                  data-frame
                  id={f.shared ? "shared-post" : undefined}
                  data-testid={f.ad ? "sponsored-post" : undefined}
                  className={`snap-center shrink-0 w-[88%] max-h-[calc(100vh-210px)] overflow-y-auto overscroll-x-contain rounded-xl ${f.shared ? "ring-2 ring-purple-400" : ""}`}
                >
                  {f.ad && (
                    <span className="inline-block mb-1 text-[10px] uppercase tracking-wide bg-gray-100 text-gray-500 rounded px-1.5 py-0.5">Sponsored</span>
                  )}
                  <ReelFrame>
                    <PostCard
                      post={f.post}
                      viewerAuthId={authId}
                      saved={savedIds.includes(String(f.post.id))}
                      onSaveToggle={() => handleSaveToggle(f.post)}
                      onLikeToggle={() => handleLikeToggle(f.post)}
                      onDelete={() => handleDelete(f.post)}
                      onOpenProvider={() => f.post.provider?.id && navigate(`/user/providers/${f.post.provider.id}`)}
                    />
                  </ReelFrame>
                </div>
              ))}
              {hasMore && !savedOnly && (
                <div data-frame className="snap-center shrink-0 w-[88%] flex items-center justify-center">
                  <Button variant="outline" onClick={() => load({ append: true })} disabled={loadingMore} data-testid="feed-load-more">
                    {loadingMore ? "Loading..." : "Load more"}
                  </Button>
                </div>
              )}
            </div>
            {frameIdx > 0 && (
              <button type="button" onClick={() => goFrame(-1)} aria-label="Previous post" className="hidden sm:flex absolute left-0 top-1/2 -translate-y-1/2 h-9 w-9 items-center justify-center rounded-full bg-white/90 shadow ring-1 ring-purple-200 text-purple-700" data-testid="feed-prev">
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            {frameIdx < frames.length - 1 && (
              <button type="button" onClick={() => goFrame(1)} aria-label="Next post" className="hidden sm:flex absolute right-0 top-1/2 -translate-y-1/2 h-9 w-9 items-center justify-center rounded-full bg-white/90 shadow ring-1 ring-purple-200 text-purple-700" data-testid="feed-next">
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
            <p className="text-center text-xs text-purple-700/80" data-testid="feed-frame-counter">
              {Math.min(frameIdx + 1, Math.max(frames.length, 1))} / {frames.length}{hasMore ? "+" : ""} · swipe sideways
            </p>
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
      <Footer />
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
    <Card className="overflow-hidden bg-white/95" data-testid={`post-card-${post.id}`}>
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

      {/* Image */}
      <div className="bg-gray-100">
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
            return <PostGallery post={post} images={images} compact={compact} />;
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
