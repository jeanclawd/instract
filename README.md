# instract

Turns a video into images, and its sound into text if you want. It is made for short videos saved from Instagram or TikTok: a recipe, a list of places, a tutorial. Read the result yourself, or give it to an agent.

It is a web page that you can install on a phone. There is no server: the video stays on your device. The interface is in French.

**[Open instract](https://jeanclawd.github.io/instract/)**

[![Walkthrough: choosing a video, setting the rate, taking the images, looking at one, setting repeats aside, the transcript, and the folder for an agent](docs/media/v0.1.0.gif)](docs/media/v0.1.0.mp4)

*The app in 43 seconds, [also as an MP4](docs/media/v0.1.0.mp4), without sound. It shows the real app and what it really takes from the video. The recipe video is invented, the transcript is a sample, and OpenRouter's sign-in page and the wait for the transcript are cut.*

## How to use it

1. **Save the video on your phone.** In Instagram or TikTok: Share, then Save or Download, when the author allows it. A web page cannot fetch a video from a link: these sites refuse it, and instract says so.
2. **Open instract and choose the video.** On Android, once instract is installed, you can also share the video to it from the gallery.
3. **Set the rate**, from one image every 30 seconds to 10 a second. The number of images and their approximate weight show before you start. You can also set the start, the end, the size and the format.
4. **Sort the images.** Tap one to see it full screen. Tick some to download, share or delete only those. "Écarter les images presque identiques" hides the repeats, with a threshold that you can change.
5. **Transcribe, if you want.** Sign in to OpenRouter, or paste an OpenRouter or OpenAI key. Only the sound of the chosen part is sent.
6. **"Télécharger le dossier complet"** makes a ZIP for an agent:

```
index.md      each image, its time, and what is said while it shows
texte.txt     the transcript, with times and voices
images/       0001_0m00s00.jpg, 0002_0m02s00.jpg…
```

Only use videos that you are allowed to use.

## How it works

| Part | Where |
|---|---|
| Which images to take, and the memory limit | `src/plan.ts` |
| Images, with the browser's own player | `src/video.ts` |
| Images when the browser cannot read the video, and the sound | `src/ffmpeg.ts` |
| Nearly identical images | `src/similar.ts` |
| Sign-in and keys, transcription | `src/connect.ts`, `src/transcribe.ts` |
| Folder for an agent, ZIP | `src/folder.ts`, `src/zip.ts` |
| Work kept on the device | `src/keep.ts` |
| Offline use, Share menu | `src/sw.js` |
| All texts | `src/fr.ts` |

**Why two ways to take images.** We measured a video of 60 s, 1080×1920, 30 images a second, H.264, 46 MB, on a computer with 2 cores and no graphics card, in Chrome:

| Images | Browser's player | ffmpeg.wasm |
|---|---|---|
| 30 (one every 2 s) | 23 s | 56 s |
| 60 (one a second) | 45 s | 66 s |
| 180 (three a second) | 135 s | not measured |
| Most memory, all page processes together | 670 to 880 MB | 460 to 550 MB |

The player wins on speed, needs no download and can use the video chip of a phone, which this computer does not have. ffmpeg uses less memory here and reads formats that the browser refuses, such as HEVC in some browsers. So the player goes first, and ffmpeg takes over when it fails. Add `?moteur=ffmpeg` to the address to compare on your device.

**ffmpeg comes from our own address**, not from a public one, so that the page contacts nobody else and works offline. It is 35 MB and only loads when needed: for the sound, or for a video that the browser cannot read. It is the version with one thread: the other one needs special headers and is less reliable on phones.

**Security.** The `Content-Security-Policy` in `netlify.toml`, also written in the page, lets the page contact OpenRouter and OpenAI, and nothing else. The key is stored as plain text in the browser: use one with a spending limit.

## Limits

- 600 images or about 400 MB for one extraction. The weight is an estimate.
- Transcription: 60 minutes at once with OpenRouter, 20 with OpenAI.
- The page must stay on the screen while it works. Phones pause hidden pages.
- A video above 300 MB is not kept: after a reload, or after signing in, choose it again to transcribe it. The images are kept.
- iPhone has no Share menu for web apps: choose the video in instract.

## Not tested

- Real phones, Safari and Firefox. The tests run in Chrome on Linux.
- Real accounts at OpenRouter and OpenAI. The tests use stand-ins.
- Files from TikTok. One real Instagram video, without sound, was read in Chrome on Linux. The tests use generated videos: H.264, HEVC and VP8.

## Work on it

```sh
npm ci
npm run dev
npm test
npm run build
npm run test:e2e   # needs Chrome and ffmpeg; screenshots go to tests/shots
```

`CHROME` gives the path of Chrome when it is not `/usr/bin/google-chrome`.

## Publish it

**GitHub Pages** shows the live version: each push to `main` that passes the tests is published by `.github/workflows/ci.yml`. Pages cannot send headers, so the build also writes the policy in the page. Two differences with a site of its own: other sites can show it in a frame, and the other pages of the same `github.io` address can read what it saves, the key included.

**On Netlify**, import the repository. `netlify.toml` holds the settings: build command `npm run build`, publish directory `dist`, no environment variable. The sign-in with OpenRouter works at any https address.

To serve it under a path instead of at the top of a site: `INSTRACT_BASE=/something/ npm run build`, then serve `dist` there over https, with the header of `netlify.toml` if you can. It works behind a password (HTTP basic authentication).

## Licenses

The programs that instract uses are listed in [public/licenses.txt](public/licenses.txt), which is published with the site. **FFmpeg is under the GPL, version 2 or later**: whoever publishes the site distributes it, and must keep that notice with its link to the source.
