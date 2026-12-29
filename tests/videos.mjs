// Makes the test videos with ffmpeg: nothing in them is anybody's work.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

const at = "tests/videos";
const make = (name, args) => existsSync(`${at}/${name}`) || execFileSync("ffmpeg", ["-v", "error", "-y", ...args, `${at}/${name}`]);
/** Nine squares write the number of the frame in binary, so that a test can tell which one it got. */
const counted = Array.from({ length: 9 }, (_, i) => `drawbox=x=${i * 40}:y=0:w=40:h=40:t=fill:color=white:enable='mod(floor(n/${2 ** i}),2)'`).join(",");
const picture = (seconds, rate = 30) => ["-f", "lavfi", "-i", `testsrc2=s=360x640:r=${rate}:d=${seconds},drawbox=x=0:y=0:w=360:h=40:t=fill:color=black,${counted}`];
const tone = (seconds) => ["-f", "lavfi", "-i", `sine=440:d=${seconds}`];
const h264 = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"];

export function videos() {
  mkdirSync(at, { recursive: true });
  make("recette.mp4", [...picture(12), ...tone(12), ...h264, "-c:a", "aac"]);
  make("silent.mp4", [...picture(3), ...h264]);
  make("sound.mp4", [...tone(3), "-c:a", "aac"]);
  make("hevc.mp4", [...picture(6), ...tone(6), "-c:v", "libx265", "-preset", "ultrafast", "-x265-params", "log-level=error", "-pix_fmt", "yuv420p", "-tag:v", "hvc1", "-c:a", "aac"]);
  // Long enough to be cancelled, even on a fast computer.
  make("busy.mp4", [...picture(40), ...h264]);
  make("busy-hevc.mp4", [...picture(40), "-c:v", "libx265", "-preset", "ultrafast", "-x265-params", "log-level=error", "-pix_fmt", "yuv420p", "-tag:v", "hvc1"]);
  // As a browser records: the file does not say how long it is.
  make("recorded.webm", [...picture(4), "-c:v", "libvpx", "-b:v", "1M", "-live", "1", "-f", "webm"]);
  // A phone films lying down and writes that the picture must be turned.
  make("lying.mp4", ["-f", "lavfi", "-i", "color=red:s=640x360:r=30:d=2", ...h264]);
  existsSync(`${at}/turned.mp4`) || execFileSync("ffmpeg", ["-v", "error", "-y", "-display_rotation", "90", "-i", `${at}/lying.mp4`, "-c", "copy", `${at}/turned.mp4`]);
  // Four slides of three seconds.
  const slides = ["navy", "orange", "green", "white"].flatMap((c) => ["-f", "lavfi", "-i", `color=${c}:s=360x640:r=30:d=3,noise=alls=6:allf=t`]);
  make("slides.mp4", [...slides, "-filter_complex", "concat=n=4", ...h264]);
  make("long.mp4", ["-f", "lavfi", "-i", "color=teal:s=360x640:r=5:d=1500", "-f", "lavfi", "-i", "anullsrc=d=1500", ...h264, "-c:a", "aac", "-b:a", "16k"]);
  writeFileSync(`${at}/broken.mp4`, "This is not a video. ".repeat(500));
  return at;
}
