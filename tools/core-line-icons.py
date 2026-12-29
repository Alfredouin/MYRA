#!/usr/bin/env python3
"""the browser line icons (10 Dec 2026, replace_icons recording): every Settings
icon redrawn in one sharp line style: a 24px grid, thin even strokes, square
corners and small detail ticks. Writes src/zen/settings/line-icons/*.svg.
Run again after changing a drawing."""
import os
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "src", "zen", "settings", "line-icons")

# Small helpers for the recurring pieces.
def ticks_lr(y1, y2, x_left=2, x_right=22, n=2):
    """Short horizontal ticks on both sides (the reference's 'radiating' marks)."""
    ys = [y1 + (y2 - y1) * i / (n - 1) for i in range(n)] if n > 1 else [y1]
    out = ""
    for y in ys:
        out += f'<path d="M{x_left} {y:g}h2.5M{x_right - 2.5} {y:g}h2.5"/>'
    return out

SHIELD = "M5 3.5h14V13l-7 7.5-7-7.5z"
I = {
 # --- Look ---
 "palette.svg": '<path d="M12 3.5a8.5 8.5 0 1 0 0 17h1.5v-3.5h3.5a3.5 3.5 0 0 0 3.5-3.5V12A8.5 8.5 0 0 0 12 3.5z"/><path d="M7.5 10.5h2v2h-2zM11 6.5h2v2h-2zM14.5 9h2v2h-2z"/>',
 "wand-sparkle.svg": '<path d="M4 20 15 9M13.5 7.5l3 3"/><path d="M18 2.5v4M16 4.5h4M8 3.5v2M7 4.5h2M20 13v2M19 14h2"/>',
 "window.svg": '<path d="M3 4.5h18v15H3zM3 8.5h18"/><path d="M5.5 6.5h1M8 6.5h1"/>',
 "text-size.svg": '<path d="M3 6V4h10v2M8 4v16M6 20h4"/><path d="M14 12v-1.5h7V12M17.5 10.5V20M16 20h3"/>',
 "paintbrush.svg": '<path d="M20.5 3.5 11 13l2 2 9.5-9.5zM11 13H8.5L6 15.5V20.5h5L13 18v-3"/>',
 "face-sun.svg": '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
 "moon-stars.svg": '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/><path d="M17 3v4M15 5h4M21 9v2M20 10h2"/>',
 "edit-theme.svg": '<path d="M4 20h4L19.5 8.5l-4-4L4 16z"/><path d="M13.5 6.5l4 4M2 22h4"/>',
 "sparkles.svg": '<path d="M10 3.5 11.8 9l5.7 1.8-5.7 1.8L10 18.5l-1.8-5.9L2.5 10.8 8.2 9z"/><path d="M18.5 2.5v4M16.5 4.5h4M19 16v4M17 18h4"/>',
 "square-wand-sparkle.svg": '<path d="M3.5 3.5h11v11h-11z"/><path d="M14.5 14.5 21 21"/><path d="M19 3v4M17 5h4M7 9h4"/>',
 "eyedropper.svg": '<path d="M14 6l4 4M15.5 3.5l5 5-2.5 2.5-5-5zM13 8 4.5 16.5V19.5h3L16 11"/><path d="M2.5 21.5l2-2"/>',
 "sliders.svg": '<path d="M3 6h9M16 6h5M3 12h3M10 12h11M3 18h11M18 18h3"/><path d="M12 4v4h4V4zM6 10v4h4v-4zM14 16v4h4v-4z"/>',
 "lightbulb.svg": '<path d="M12 2.5a6.5 6.5 0 0 0-4 11.6V17h8v-2.9a6.5 6.5 0 0 0-4-11.6z"/><path d="M9 20h6M10.5 22.5h3M2 9h2M20 9h2M4.5 3.5l1.5 1.5M19.5 3.5 18 5"/>',
 "dice.svg": '<path d="M3.5 3.5h17v17h-17z"/><path d="M7 7h2v2H7zM15 7h2v2h-2zM11 11h2v2h-2zM7 15h2v2H7zM15 15h2v2h-2z"/>',
 "screen.svg": '<path d="M2.5 4.5h19v12h-19zM8 20.5h8M12 16.5v4"/><path d="M5 7v2M5 7h2"/>',
 "sidebar.svg": '<path d="M3 4h18v16H3zM9 4v16"/><path d="M5 7.5h2M5 10.5h2M5 13.5h2"/>',
 "sidebars-right.svg": '<path d="M3 4h18v16H3zM15 4v16"/><path d="M17 7.5h2M17 10.5h2M17 13.5h2"/>',
 "split.svg": '<path d="M3 4h18v16H3zM12 4v16"/><path d="M6 8h3M15 8h3"/>',
 "tab.svg": '<path d="M2.5 20.5h19"/><path d="M5 20.5V6.5h10l2 3v11"/><path d="M8 10.5h4"/>',
 "duplicate-tab.svg": '<path d="M8 8h13v13H8z"/><path d="M5 16H3V3h13v2"/><path d="M14.5 11.5v6M11.5 14.5h6"/>',
 "container-tab.svg": '<path d="M3 3.5h7.5v7.5H3zM13.5 3.5H21v7.5h-7.5zM3 13h7.5v7.5H3zM13.5 13H21v7.5h-7.5z"/><path d="M6 7h1.5M16.5 16.5H18"/>',
 "menu.svg": '<path d="M3 6h18M3 12h18M3 18h12"/><path d="M19 18h2"/>',
 "pin.svg": '<path d="M8.5 3h7M10 3v6l-4 4v2h12v-2l-4-4V3M12 15v6.5"/>',
 "essential-add.svg": '<path d="M12 2.5 15 6h4v4l3 2-3 2v4h-4l-3 3.5L9 18H5v-4l-3-2 3-2V6h4z"/><path d="M12 8.5v7M8.5 12h7"/>',
 "library.svg": '<path d="M3.5 3.5h4v17h-4zM7.5 6h4v14.5h-4zM13 5.5l3.8-1 4 15.7-3.8 1z"/><path d="M4.5 7h2M8.5 9.5h2"/>',
 "history.svg": '<path d="M12 3.5a8.5 8.5 0 1 1 0 17"/><path d="M12 7.5V12h4"/><path d="M3 12h6M3 15.5h6M3 19h6"/>',
 "folder.svg": '<path d="M3 4.5h6l2 2.5h10v12.5H3z"/><path d="M3 10h18"/>',
 "open.svg": '<path d="M13 3.5h7.5V11M20.5 3.5 11 13"/><path d="M17.5 14v6.5h-14V6.5H10"/>',
 "popup.svg": '<path d="M3 4h18v16H3z"/><path d="M8 9h10v8H8z"/><path d="M5 6.5h1.5"/>',
 "private-window.svg": '<path d="M3 4h18v16H3zM3 8h18"/><path d="M6 14.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13 14.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M11 14h2"/>',
 "reader-mode.svg": '<path d="M2.5 5h7.5l2 2 2-2h7.5v14h-7.5l-2 2-2-2H2.5z"/><path d="M12 7v14M5 9h4M5 12h4M15 9h4M15 12h4"/>',
 "home.svg": '<path d="M3 10.5 12 3l9 7.5V21H3z"/><path d="M9.5 21v-6.5h5V21"/>',
 "plus.svg": '<path d="M12 4v16M4 12h16"/>',
 "check.svg": '<path d="M4 12.5 9.5 18 20 6"/>',
 "close.svg": '<path d="M5 5l14 14M19 5 5 19"/>',
 "info.svg": '<circle cx="12" cy="12" r="9"/><path d="M12 10.5V17M12 7v1.5"/>',
 "blank.svg": '<path d="M5 3h10l4 4v14H5z"/><path d="M15 3v4h4"/>',
 "link.svg": '<path d="M10 14 14 10"/><path d="M8.5 11 5 14.5a3.5 3.5 0 0 0 5 5L13.5 16M15.5 13 19 9.5a3.5 3.5 0 0 0-5-5L10.5 8"/>',
 "mail.svg": '<path d="M2.5 5h19v14h-19z"/><path d="m2.5 5 9.5 8 9.5-8"/>',
 "reload.svg": '<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20.5 3v5h-5"/>',
 "arrow-rotate-anticlockwise.svg": '<path d="M4 12a8 8 0 1 0 2.3-5.7"/><path d="M3.5 3v5h5"/>',
 "arrows-expand.svg": '<path d="M14 3.5h6.5V10M10 20.5H3.5V14M20.5 3.5 14 10M3.5 20.5 10 14"/>',
 "move-cursor.svg": '<path d="M12 2.5v19M2.5 12h19"/><path d="m9 5.5 3-3 3 3M9 18.5l3 3 3-3M5.5 9l-3 3 3 3M18.5 9l3 3-3 3"/>',
 "manage.svg": '<path d="M3 6h3M10 6h11M3 12h11M18 12h3M3 18h7M14 18h7"/><path d="M6 4v4h4V4zM14 10v4h4v-4zM10 16v4h4v-4z"/>',
 "picture.svg": '<path d="M3.5 3.5h17v17h-17z"/><path d="m3.5 17 5-5 4 4 3-3 5 5"/><circle cx="8.5" cy="8" r="1.5"/>',
 "grid.svg": '<path d="M3.5 3.5h7v7h-7zM13.5 3.5h7v7h-7zM3.5 13.5h7v7h-7zM13.5 13.5h7v7h-7z"/>',
 "settings.svg": '<path d="M10 2.5h4l.6 2.6 1.8 1 2.6-.8 2 3.4-2 1.9v2.1l2 1.9-2 3.4-2.6-.8-1.8 1-.6 2.6h-4l-.6-2.6-1.8-1-2.6.8-2-3.4 2-1.9V11L2.5 9.1l2-3.4 2.6.8 1.8-1z"/><path d="M9.5 9.5h5v5h-5z"/>',
 "hammer.svg": '<path d="M9 3.5h6l4.5 4.5-3 3-7.5-7.5z"/><path d="M12.5 9.5 3.5 18.5l2 2 9-9"/>',
 "tool-profiler.svg": '<path d="M3 20.5h18"/><path d="M5 17V12h3v5zM10.5 17V6h3v11zM16 17V9h3v8z"/>',
 "bolt.svg": '<path d="M13.5 2.5 5 13.5h6l-1 8 8.5-11h-6z"/>',
 "save.svg": '<path d="M3.5 3.5h13l4 4v13h-17z"/><path d="M7 3.5V8h8V3.5M7 20.5v-7h10v7"/>',
 "trash.svg": '<path d="M3.5 6h17M9 6V3.5h6V6M5.5 6l1 15h11l1-15"/><path d="M10 10v7M14 10v7"/>',
 "forget.svg": '<path d="M3.5 6h17M9 6V3.5h6V6M5.5 6l1 15h11l1-15"/><path d="M9.5 10.5l5 5M14.5 10.5l-5 5"/>',
 "camera.svg": '<path d="M2.5 7h4.5l2-3h6l2 3h4.5v13h-19z"/><circle cx="12" cy="13" r="3.5"/>',
 "screenshot.svg": '<path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/><path d="M8 8h8v8H8z"/>',
 "microphone.svg": '<path d="M9 2.5h6v11H9z"/><path d="M5.5 10.5a6.5 6.5 0 0 0 13 0M12 17v4.5M8.5 21.5h7"/>',
 "geo.svg": '<path d="M12 21.5 5.5 14a7.5 7.5 0 1 1 13 0z"/><path d="M12 6.5 14.5 9 12 11.5 9.5 9z"/>',
 "desktop-notification.svg": '<path d="M5.5 17V10a6.5 6.5 0 0 1 13 0v7l2 2h-17z"/><path d="M10 21.5h4M12 2v1.5"/>',
 "autoplay-media.svg": '<path d="M3 4.5h18v15H3z"/><path d="M10 9v6l5-3z"/><path d="M5.5 7h1"/>',
 "media-play.svg": '<path d="M6 3.5v17L20 12z"/>',
 "media-next.svg": '<path d="M4 4.5v15L15 12zM19 4.5v15"/>',
 "media-unmute.svg": '<path d="M3 9h4l5-5v16l-5-5H3z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
 "video-fill.svg": '<path d="M2.5 6h13v12h-13z"/><path d="M15.5 10.5 21.5 7v10l-6-3.5"/>',
 "xr.svg": '<path d="M2.5 7h19v10h-6.5l-3-3-3 3H2.5z"/><path d="M6 11h2M16 11h2"/>',
 "permissions.svg": '<path d="M5 10.5h14v10H5z"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/><path d="M12 14v3"/>',
 "permissions-fill.svg": '<path d="M5 10.5h14v10H5z"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/><path d="M10.5 14h3v3h-3z"/>',
 "passwords.svg": '<path d="M2.5 8h19v8h-19z"/><path d="M6 12h.01M9.5 12h.01M13 12h.01" stroke-width="2.5"/><path d="M16.5 12h3"/>',
 "persistent-storage.svg": '<path d="M4 4h16v5H4zM4 9h16v5H4zM4 14h16v6H4z"/><path d="M7 6.5h2M7 11.5h2M7 17h2"/>',
 "cookies-fill.svg": '<path d="M20.5 12A8.5 8.5 0 1 1 12 3.5a3 3 0 0 0 3.5 3.5 3 3 0 0 0 5 5z"/><path d="M8 9h1.5v1.5H8zM12 14h1.5v1.5H12zM7.5 14.5h1v1h-1z"/>',
 "security.svg": f'<path d="{SHIELD}"/><path d="m9 10.5 3 2.5 3-2.5"/>',
 "security-fill.svg": f'<path d="{SHIELD}"/><path d="M9.5 9h5v5h-5z"/>',
 "security-broken.svg": f'<path d="{SHIELD}"/><path d="m10 7.5 3 3-2 2 3 3"/>',
 "security-warning.svg": f'<path d="{SHIELD}"/><path d="M12 7.5v5M12 15v1.5"/>',
 "tracking-protection.svg": f'<path d="{SHIELD}"/><path d="M12 6.5v8M8.5 10.5h7"/>',
 "tracking-protection-fill.svg": f'<path d="{SHIELD}"/><path d="M8.5 7h7v7h-7z"/><path d="M8.5 7l7 7"/>',
 "block.svg": '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
 "signature.svg": '<path d="M3 17c3-1 4-9 6-9s-1 9 1 9 2-4 4-4 1 3 3 3 2-1 4-1"/><path d="M3 21h18"/>',
 "spell-check.svg": '<path d="M3 15 7 4h1l4 11M4.5 11h6"/><path d="m12.5 17.5 3 3 6-7"/>',
 "translations.svg": '<path d="M2.5 5h10M7.5 3v2M4.5 5c1 4 4 6.5 7 7.5M10.5 5c-1 4-3.5 6.5-7 7.5"/><path d="m12.5 21 4-10h1l4 10M14 17.5h6"/>',
 "text-title-case.svg": '<path d="M2.5 5h9M7 5v14"/><path d="M14 19 17.5 9h1L22 19M15.2 15.5h5.6"/>',
 "text-uppercase.svg": '<path d="m2.5 19 4-14h1l4 14M4 14h6"/><path d="m12.5 19 4-14h1l4 14M14 14h6"/>',
 "search-glass.svg": '<path d="M4 4h11v11H4z"/><path d="m15 15 5.5 5.5"/><path d="M7 7h2"/>',
 "search-page.svg": '<path d="M5 3h10l4 4v5"/><path d="M5 3v18h6"/><path d="M13 13h6v6h-6zM19 19l2.5 2.5"/>',
 "send-to-device.svg": '<path d="M7 2.5h10v19H7z"/><path d="M10 18.5h4"/><path d="M2 10h7M6.5 7.5 9 10l-2.5 2.5"/>',
 "zoom-out.svg": '<path d="M4 4h11v11H4z"/><path d="m15 15 5.5 5.5M7 9.5h5"/>',
 "downloads.svg": '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M3.5 15v5.5h17V15"/>',
 "extension.svg": '<path d="M4 7h4.5V3.5h4V7H17v4.5h3.5v4H17V20H4z"/>',
 "algorithm.svg": '<path d="M3.5 3.5h5v5h-5zM15.5 15.5h5v5h-5z"/><circle cx="18" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="M8.5 6h7M6 8.5v7M18 8.5v7M8.5 18h7"/><path d="M10.5 10.5h3v3h-3z"/>',
}

# The native plugins' own icons (Settings and the Plugins menu), same style.
PLUGINS = {
 "shield.svg": f'<path d="{SHIELD}"/><path d="m9 10.5 3 2.5 3-2.5"/>',
 "sidepanels.svg": '<path d="M3 4h18v16H3zM15 4v16"/><path d="M17 7.5h2M17 10.5h2M5 7.5h6"/>',
 "darkmode.svg": '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/><path d="M17 3v4M15 5h4"/>',
 "youtube.svg": '<path d="M2.5 5.5h19v13h-19z"/><path d="M10 9v6l5-3z"/>',
 "youtube-accent.svg": '<path d="M2.5 5.5h19v13h-19z"/><path d="M10 9v6l5-3z"/><path d="M5 3v-1M19 3v-1"/>',
 "downloader.svg": '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M3.5 15v5.5h17V15"/><path d="M2 9h2.5M19.5 9H22"/>',
 "later.svg": '<path d="M5 3h14v18l-7-5-7 5z"/><path d="M12 7v4h3"/>',
 "cinema.svg": '<path d="M3 4h18v16H3zM7 4v16M17 4v16M3 8h4M3 12h4M3 16h4M17 8h4M17 12h4M17 16h4"/>',
}

# Settings paints these as masks (any opaque colour works).
def svg(body, w):
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
            f'stroke="#000" stroke-width="{w}" stroke-linecap="square" stroke-linejoin="miter" stroke-miterlimit="10">'
            f'{body}</svg>\n')

# A plugin's badge: the line icon in white on a dark square tile, as in the
# reference picture.
def tile(body, w):
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">'
            '<rect width="24" height="24" rx="5.5" fill="#141417"/>'
            '<rect x=".5" y=".5" width="23" height="23" rx="5" fill="none" stroke="#fff" stroke-opacity=".08"/>'
            '<g transform="translate(5 5) scale(.5834)" fill="none" stroke="#f4f4f7" '
            f'stroke-width="{w}" stroke-linecap="square" stroke-linejoin="miter" stroke-miterlimit="10">{body}</g></svg>\n')

def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(os.path.join(OUT, "plugins"), exist_ok=True)
    for name, body in I.items():
        with open(os.path.join(OUT, name), "w") as f:
            f.write(svg(body, 1.4))
    for name, body in PLUGINS.items():
        with open(os.path.join(OUT, "plugins", name), "w") as f:
            f.write(tile(body, 2.2))
    print(len(I), "icons,", len(PLUGINS), "plugin icons")

if __name__ == "__main__":
    main()
