// Small clickable thumbnails of attached screenshots (admin views).
export default function ScreenshotGallery({ urls }) {
  const list = Array.isArray(urls) ? urls : [];
  if (!list.length) return null;
  return (
    <div className="flex flex-wrap gap-2 mt-2" data-testid="screenshot-gallery">
      {list.map((u) => (
        <a key={u} href={u} target="_blank" rel="noreferrer" title="Open full size">
          <img src={u} alt="Screenshot" className="h-20 w-20 rounded-lg border object-cover" />
        </a>
      ))}
    </div>
  );
}
