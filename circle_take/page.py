"""Writes the card page the viewer reads. The text is language-neutral so that
switching languages never loses a draft; quick picks carry both wordings."""
import json
from html import escape
from urllib.parse import quote


def attr(s):
    return escape(str(s), quote=True)


def src(item):
    return attr(quote(item.rel) + "?v=" + item.stamp)


def pick(en, zh, num=None):
    n = ' data-num="%d"' % num if num is not None else ""
    return '<button type="button" class="qbtn" data-fill="%s" data-fill-zh="%s"%s></button>' % (attr(en), attr(zh), n)


def picks_for(card):
    if card.kind == "script":
        return [pick("Script approved", "这版剧本通过"), pick("Needs another pass", "退回修改")]
    if card.kind == "takes":
        return [pick("Use take %d" % v.take, "用 %d 号" % v.take, v.take) for v in card.videos] + [pick("None of these, go again", "都不行")]
    if len(card.videos) == 1 and not card.images:
        return [pick("Good, cut it in", "顺，就这么接"), pick("Retake this one", "重拍")]
    if card.videos:
        return [pick("All good, keep going", "都可以，往下走"), pick("Change the marked ones, keep the rest", "记号的几条微调，其余通过")]
    return [pick("All good, keep going", "都可以，往下走"), pick("None of these, go again", "都不行")]


def body_for(card):
    out = []
    if card.videos:
        out.append('<div class="vids">')
        for i, v in enumerate(card.videos):
            data = ' data-take="%d" data-tag="%d" data-title=""' % (v.take, v.take) if card.kind == "takes" else ""
            out.append('<div class="vbox"><video data-label="%s"%s src="%s" controls playsinline preload="metadata"></video></div>' % (attr(v.label), data, src(v)))
        out.append("</div>")
    for a in card.audios:
        out.append('<div class="audio-track"><b>%s</b><audio data-label="%s" src="%s" controls preload="none"></audio></div>' % (escape(a.label), attr(a.label), src(a)))
    if card.images:
        out.append('<div class="pics">')
        for im in card.images:
            out.append('<figure><img src="%s" alt="%s"><figcaption>%s</figcaption></figure>' % (src(im), attr(im.label), escape(im.label)))
        out.append("</div>")
    if card.script:
        try:
            text = card.script.path.read_bytes().decode("utf-8-sig", "replace")
        except OSError:
            text = ""
        out.append("<pre>%s</pre>" % escape(text.replace("\r\n", "\n")))
    return "".join(out)


def render(cards, fid):
    if not cards:
        main = "<p>Nothing to review</p>"
    else:
        names = {"cast", "references", "reference", "定妆"}
        cast = [{"name": f.label.replace("_", " ")[:24], "ref": quote(f.rel) + "?v=" + f.stamp}
                for c in cards if c.scene.lower() in names for f in c.images][:24]
        refs = attr(json.dumps(cast, ensure_ascii=False))
        main = "".join(
            '<article class="card" data-id="%s" data-title="%s" data-short="%s" data-version="%s" data-prev="%s" data-answered="%s" data-cast="%s"><div><h2>%s</h2>%s</div>'
            '<div class="decision-box"><div class="quick-row">%s</div><textarea></textarea></div></article>'
            % (attr(c.id), attr(c.title), attr(c.short), c.version, attr(c.prev), c.answered, "[]" if c.scene.lower() in names else refs, escape(c.title), body_for(c), "".join(picks_for(c)))
            for c in cards)
    return ('<!doctype html><html><head><meta charset="utf-8"><title>Circle Take</title></head>'
            '<body data-folder="%s"><header><h1>Circle Take</h1></header><main>%s</main></body></html>' % (fid, main))
