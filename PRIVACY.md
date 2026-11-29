# Privacy and network use

Atlas VTT works offline. Maps, tokens, notes, audio and settings stay in your vault. Atlas connects to the internet only to look for a newer version of itself (which you can switch off) and when you choose to: to download a compendium source, to load an image from a web address, or to open an issue report in your browser. Online play talks to the relay that runs on your own machine.

- No telemetry, no analytics, no ads.
- You need no account to use Atlas. Online play signs in to your own relay, not to an outside service.
- No code is downloaded or executed from the internet, and the plugin does not update itself.

## Network access

**Update check.** Once when Obsidian starts and then every hour, Atlas reads the list of tags of the campaign image, `kunail0804/atlas-relay` on Docker Hub (`https://hub.docker.com/v2/repositories/kunail0804/atlas-relay/tags`), and compares the newest version it names with yours. The request carries nothing about you or your vault; Docker Hub sees your IP address, as with any web request. Atlas never downloads or installs the update: **Update** copies the launcher's command (`atlas start`) to the clipboard, and starting the campaign again brings the new plugin. **What's new** opens the releases of the fork on GitHub (`https://github.com/kunail0804/atlas-vtt/releases`) in your browser. Switch the check off in **Settings → Atlas VTT → Updates → Check for updates**; while it is off, Atlas makes no such request unless you press **Check now**.

**Compendium sources.** When you download a compendium source, Atlas fetches its file from the fork's releases on GitHub (`https://github.com/kunail0804/atlas-vtt/releases/download/…`) and checks it against the fingerprint it expects before installing anything. GitHub sees your IP address.

If you set a token or map background to an `http://` or `https://` image URL, or copy an image that a note embeds from an external URL, that image is downloaded from the address in question. Images stored in your vault cause no network traffic.

## Online play

Online play lets you host a table that your players join from their web browsers. It is off until you turn on **Online play** in the command palette's **Experimental features** page. While it is off, Atlas makes no connection for it.

**Your relay.** The table server is the relay of your campaign, which the launcher runs on your own machine in a Docker container. Atlas talks to it over loopback (`http://127.0.0.1:8787`), which never leaves your machine: signing in, starting a table and uploading the files your players need all go there. The sign-in token is kept in Obsidian's secret storage on this device (Obsidian 1.11.4 or newer; older versions cannot sign in), never in the plugin's data or in a synced file, and is sent only to that relay. The relay keeps the token, its tables and the uploaded files in its own data folder on your machine.

**Running a table.** Nothing is sent until you start a table. Your players reach the relay through a Cloudflare Tunnel, at your campaign's public address, and receive what they may see: the scene you share as they see it (map, tokens, fog and lighting), images you show them, and what happens at the table, such as dice rolls, chat, loot you hand out, and their characters' sheets, quests and world map. The files they need (maps, token art, handouts, sounds) are stored by your relay under names only your players are given, and loaded by their browsers from it. Cloudflare carries the players' traffic to your machine and sees their IP addresses, as with any web request. Players need no account: they join with your link, the join code and a name of their choice.

**On this device.** The running table, its log and your players' sheets are kept in `atlas-vtt/.atlas-data/online.json`, a folder sync tools do not carry.

**Error reports and feedback.** **Send error reports** (off by default) sends online play's own errors to your relay, without the table's code, secret, join code or the players' names. Feedback you send from the online panel goes there too. The relay writes both to files in its data folder (`feedback.jsonl`, `reports.jsonl`, up to 1 MB each); nothing goes further.

## Files outside the vault

Atlas VTT reads files outside your vault only when you choose them for import, or link a folder of music or ambience on the Sound page. Atlas then lists that folder, reads the files you play, and on your command renames, moves or sends them to the system trash; nothing from it leaves your computer unless you share a sound at an online table. The link stays on this device. Random-table imports read selected PDF, XLSX, CSV, TSV, Markdown and text files on your device and create Markdown notes inside your vault. The source files are not changed or uploaded. Atlas does not scan other files on your device.

PDF imports use Obsidian's bundled PDF reader. XLSX imports read XML parts locally; the Open XML namespace identifiers in those parts are format names, not network requests.

## Code execution

When the optional [Fantasy Statblocks](https://github.com/javalent/fantasy-statblocks) plugin is installed, Atlas VTT renders creature statblocks with that plugin's layouts. Layouts can contain small JavaScript callbacks (for example to format a modifier). Atlas VTT runs those callbacks exactly as Fantasy Statblocks does. They come only from Fantasy Statblocks' own layout data on your computer — never from note content or the internet. That includes layouts you imported from someone else, so only import layouts you trust, as you would for Fantasy Statblocks itself. Without Fantasy Statblocks installed, no such code runs.

Atlas VTT converts imported images in background workers so Obsidian stays responsive. The workers run code bundled in the plugin's `main.js`, started from a local blob URL; nothing is downloaded, and they only receive the images you import.

## Issue reports

The **Report an issue** command and **Settings → Atlas VTT → Help and feedback**
open a form inside Obsidian. Nothing is sent from Atlas. **Open on GitHub** opens
the fork's new-issue page (`https://github.com/kunail0804/atlas-vtt/issues/new`)
in your browser, with the report filled in; the issue exists only once you post
it there, with your GitHub account, and it is then public. A report too long for
a link is copied to your clipboard for you to paste into that page. **Copy
report** writes the report to your clipboard without opening anything.

The report includes the text you enter and the Atlas, Obsidian and Electron
versions, operating system, interface language and active theme. Community
plugin names/versions and recent Atlas errors are optional. Automated diagnostics
exclude vault names, file paths, note contents and map data; your own report
text is posted as entered.

## Clipboard and local storage

The clipboard is written only when you choose a copy action (for example "Copy image"). Interface state such as the music queue is kept in local storage on your device.
