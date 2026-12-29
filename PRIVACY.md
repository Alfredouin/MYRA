# Privacy

MYRA collects nothing about you. There is no MYRA server: no account, no
statistics, no crash reports sent on their own. Firefox's own usage reports are
switched off and locked.

Your history, tabs, bookmarks and passwords are kept in your profile on your Mac.

## What MYRA connects to on its own

| Who | What for | Turn it off |
|---|---|---|
| The filter list makers (uBlock Origin, EasyList, Brave, Peter Lowe), some through GitHub | New lists for the Firewall, about once a day | Settings › Tools › Plugins › Firewall |
| Mozilla | Security data such as revoked certificates, Firefox's shared settings, updates for add-ons, your country (to choose search engines), whether the Wi-Fi needs a sign-in, and website notifications | |
| Google and Cisco | Two parts Firefox uses to play protected and H.264 video (Widevine and OpenH264), downloaded once and kept up to date | |

As with any website, these servers can see your IP address.

## What happens when you use a feature

- **Mini Browser:** when you first open it, asks the sites it suggests (Google, WhatsApp,
  Notion) for their icons.
- **Search:** what you search for goes to the search engine you chose. Suggestions
  from it while you type are off.
- **Download Manager:** talks to the site you download from, and to GitHub for a
  newer version of [yt-dlp](https://github.com/yt-dlp/yt-dlp).
- **VPN in Super Tab:** goes through [Tor](https://www.torproject.org), or through
  Proton VPN with a file you add yourself.
- **Movie Mode, Media Dock and live folders:** ask the site for a title, picture or
  list you added (for example YouTube or GitHub).
- **Firefox Sync:** only if you sign in. Then Mozilla's rules apply.
- **Sharing a Boost** (your own changes to a site's look): uses Zen Browser's sharing server.
- **Your location:** a site gets it only after you allow it.

## Dangerous sites

This version does not include Google Safe Browsing, so no address is sent to
Google, and MYRA does not warn you about known scam sites. Take the same care you
would with any link.

Something missing or wrong here? [Open an issue](https://github.com/Alfredouin/MYRA/issues).
