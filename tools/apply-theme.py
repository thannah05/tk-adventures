#!/usr/bin/env python3
"""One-time re-theme: replaces the old earthy hex colors in the CSS files with theme variables from css/theme.css.
Idempotent (only old hex values are touched)."""
import re
M = {
 # warm light backgrounds and lines -> neutral grays
 "#f7f1e6":"var(--paper)","#fffaf2":"var(--paper-2)","#fffaf0":"var(--paper-2)","#efe6d6":"var(--t-g2)","#efe7d9":"var(--t-g2)",
 "#f1ece3":"var(--t-g2)","#f1ece2":"var(--t-g2)","#eee5d6":"var(--t-g1)","#e8dfd0":"var(--bg)","#e6dccb":"var(--t-g3)","#f3efe6":"var(--t-g1)",
 "#fbf6e6":"var(--t-g1)","#eadfcc":"var(--line)","#e0d5c3":"var(--line)","#d4c8b4":"var(--line)","#cfc5b2":"var(--line-strong)",
 "#cbbba0":"var(--line-strong)","#c4b69e":"var(--line-strong)",
 # light text on dark
 "#f3eadc":"var(--t-on-dark)","#fff8ea":"var(--t-on-dark-hi)","#d9d0c2":"var(--t-on-dark-soft)","#e8f0e6":"var(--t-on-dark)",
 # sage -> grays
 "#c3d3c4":"var(--line-strong)","#f3f7ef":"var(--t-g1)","#eef5ef":"var(--t-g1)","#e4ece3":"var(--sage-soft)","#b9cdb9":"var(--line-strong)",
 "#b7d0be":"var(--line-strong)","#cfd8cf":"var(--line-strong)","#b5d2b4":"var(--line-strong)","#b3cdb5":"var(--line-strong)",
 "#fbfdf9":"var(--paper-2)","#f6faf4":"var(--paper-2)","#e4f0e3":"var(--t-g2)","#dfe6dc":"var(--t-g3)",
 # dark greens -> charcoal
 "#1e3228":"var(--t-black)","#1e2e26":"var(--t-char)","#1a2620":"var(--t-char)","#121a16":"var(--t-black)",
 "#2a4a38":"var(--t-char-2)","#2a4234":"var(--t-char)","#3a5846":"var(--t-char-3)","#2f5a3a":"var(--t-char-2)","#2f4a3a":"var(--t-char-2)",
 "#2a6a3a":"var(--t-char-2)","#2a3c32":"var(--t-char-2)","#24382d":"var(--t-char)","#22402e":"var(--t-char-2)","#1e4a2a":"var(--t-char-2)",
 # strong gold -> red accents
 "#f6d56a":"var(--t-red-hi)","#d4a017":"var(--t-red)","#c49212":"var(--t-red-dark)","#f0c44c":"var(--t-red-light)","#e7c45a":"var(--t-red-line)",
 "#3a2c08":"var(--t-black)","#4a3808":"var(--t-red-text)","#5a4308":"var(--t-red-text)","#6a4a08":"var(--t-red-text)","#7a5a0a":"var(--t-red-text)","#8a7018":"var(--t-red-text)",
 # soft gold -> red tints
 "#fbf3dc":"var(--t-red-tint)","#f6e7a8":"var(--t-red-tint)","#f4e6b8":"var(--t-red-tint-2)","#f3e3b0":"var(--t-red-tint)","#e0c66a":"var(--t-red-line)",
 # rust -> red
 "#b5522a":"var(--rust)","#f8e6dc":"var(--t-red-tint)","#edc9b6":"var(--t-red-line)","#e7c3b0":"var(--t-red-line)","#e3b9b0":"var(--t-red-line)",
 "#e3b79f":"var(--t-red-line)","#e0a090":"var(--t-red-line)","#fbece6":"var(--t-red-tint)","#f6e9e2":"var(--t-red-tint)","#f4e3e0":"var(--t-red-tint)",
 "#a3321b":"var(--t-red-text)","#8c3d1d":"var(--t-red-text)","#7a2d1d":"var(--t-red-text)","#6a3a1a":"var(--t-red-text)","#6a2a12":"var(--t-red-text)",
 # blues -> grays
 "#e1ecf4":"var(--t-g1)","#e3f1f7":"var(--t-g1)","#b7cfe0":"var(--line-strong)","#a9d2e3":"var(--line-strong)","#1f4a6a":"var(--t-char-2)","#2f6a9a":"var(--t-char-2)","#1d5f7a":"var(--t-char-2)",
 # ink
 "#7a7166":"var(--ink-mute)","#5c5348":"var(--ink-soft)","#1c1814":"var(--ink)",
}
RGBA = [
 (r"rgba\(255,\s*250,\s*240,", "rgba(255,255,255,"), (r"rgba\(47,\s*74,\s*58,", "rgba(0,0,0,"), (r"rgba\(201,\s*162,\s*122,\s*\.18\)", "rgba(0,0,0,.08)"),
 (r"rgba\(28,\s*24,\s*20,", "rgba(0,0,0,"), (r"rgba\(181,\s*82,\s*42,", "rgba(200,16,46,"), (r"rgba\(240,\s*196,\s*76,", "rgba(255,107,125,"),
 (r"rgba\(10,\s*16,\s*12,", "rgba(8,8,8,"), (r"rgba\(232,\s*217,\s*188,", "rgba(230,230,230,"), (r"rgba\(195,\s*211,\s*196,", "rgba(210,210,210,"),
 (r"rgba\(228,\s*236,\s*227,", "rgba(235,235,235,"),
]
for f in ["css/style.css", "css/home.css", "css/account.css", "css/activity.css"]:
    s = open(f).read()
    if f == "css/style.css":
        s = re.sub(r"^:root\{.*?\n\}\n", "/* Theme variables live in css/theme.css */\n", s, count=1, flags=re.S)
    n = 0
    def rep(m):
        global n
        h = m.group(0).lower()
        if h in M: n += 1; return M[h]
        return m.group(0)
    s = re.sub(r"#[0-9a-fA-F]{6}\b", rep, s)
    for a, b in RGBA: s, k = re.subn(a, b, s); n += k
    open(f, "w").write(s)
    left = sorted(set(x.lower() for x in re.findall(r"#[0-9a-fA-F]{6}\b", s)))
    print(f, n, "replacements; hex left:", left)
