"""LP18: turn the raw phone recordings into a vertical (1080x1920) and a horizontal (1920x1080) MP4 with captions."""
import json, subprocess, sys, os

OUT = sys.argv[1]
NAVY, YELLOW = "0A1222", "F2A900"
ass_col = lambda hex_: "&H00%s%s%s" % (hex_[4:6], hex_[2:4], hex_[0:2])  # ASS is BGR

def ts(t):
    h = int(t // 3600); m = int(t % 3600 // 60); s = t % 60
    return "%d:%02d:%05.2f" % (h, m, s)

def ass(marks, speed, W, H, style_lines, tagline_pos, kicker):
    ev = []
    for a, b in zip(marks, marks[1:]):
        ev.append("Dialogue: 0,%s,%s,Cap,,0,0,0,,%s" % (ts(a["at"] / speed), ts(b["at"] / speed), a["label"].replace(",", ",")))
    end = marks[-1]["at"] / speed
    ev.append("Dialogue: 0,%s,%s,Tag,,0,0,0,,%s" % (ts(0), ts(end + 1), "{\\pos(%d,%d)}%s" % (tagline_pos[0], tagline_pos[1], "HeyBigTruck · Launching soon")))
    ev.append("Dialogue: 0,%s,%s,Kick,,0,0,0,,%s" % (ts(0), ts(end + 1), kicker))
    return "\n".join([
        "[Script Info]", "ScriptType: v4.00+", "PlayResX: %d" % W, "PlayResY: %d" % H, "WrapStyle: 0", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        *style_lines, "",
        "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text", *ev, ""])

def run(name, speed):
    marks = json.load(open(os.path.join(OUT, f"{name}-marks.json")))
    raw = os.path.join(OUT, f"{name}-raw.webm")
    first = marks[0]["at"]
    for m in marks: m["at"] = max(0.0, m["at"] - first + 0.3)  # start on the first real screen
    trim = max(0.0, first - 0.3)
    kicker = "For drivers and fleets" if name == "client" else "For repair, tire and towing shops"
    y, w = ass_col(YELLOW), "&H00FFFFFF"
    # Vertical: caption band on top, phone below.
    vstyles = [
        f"Style: Cap,Liberation Sans,62,{y},{y},&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,8,70,70,120,1",
        f"Style: Kick,Liberation Sans,36,{w},{w},&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,8,70,70,52,1",
        f"Style: Tag,Liberation Sans,34,{w},{w},&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1",
    ]
    open(os.path.join(OUT, f"{name}-v.ass"), "w").write(ass(marks, speed, 1080, 1920, vstyles, (540, 1880), kicker))
    hstyles = [
        f"Style: Cap,Liberation Sans,76,{y},{y},&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,4,130,900,0,1",
        f"Style: Kick,Liberation Sans,38,{w},{w},&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,130,900,140,1",
        f"Style: Tag,Liberation Sans,34,{w},{w},&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,1,0,0,0,1",
    ]
    open(os.path.join(OUT, f"{name}-h.ass"), "w").write(ass(marks, speed, 1920, 1080, hstyles, (130, 960), kicker))
    pre = f"trim=start={trim},setpts=(PTS-STARTPTS)/{speed},fps=30"
    jobs = {
        f"heybigtruck-{name}-vertical.mp4": (1080, 1920, f"[0:v]{pre},scale=720:1558:flags=lanczos[p];color=c=0x{NAVY}:s=1080x1920:r=30[bg];[bg][p]overlay=180:270:shortest=1,subtitles={OUT}/{name}-v.ass[o]"),
        f"heybigtruck-{name}-horizontal.mp4": (1920, 1080, f"[0:v]{pre},scale=470:1018:flags=lanczos[p];color=c=0x{NAVY}:s=1920x1080:r=30[bg];[bg][p]overlay=1290:31:shortest=1,subtitles={OUT}/{name}-h.ass[o]"),
    }
    for fn, (_, _, graph) in jobs.items():
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", raw, "-filter_complex", graph, "-map", "[o]", "-an", "-c:v", "libx264", "-preset", "slow", "-crf", "20",
                        "-pix_fmt", "yuv420p", "-movflags", "+faststart", os.path.join(OUT, fn)], check=True)
        print(fn)

run("client", 1.2)
run("provider", 1.0)
