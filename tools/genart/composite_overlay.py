# -*- coding: utf-8 -*-
"""把生成艺术图层压到成片帧上。

生成艺术模板输出的是带透明通道的 PNG 序列（见 tools/genart/render.mjs），
这里把它们逐帧 alpha 合成到已渲染的画面帧上，得到可直接进编码的新帧。

用法:
    python composite_overlay.py --frames out_film_html/frames \
        --overlay out_gen/rain --out out_film_html/frames_rain \
        --start 684 --count 216 --opacity 0.9
"""
import argparse
import os
from PIL import Image, ImageFilter


def parse_args():
    parser = argparse.ArgumentParser(description='overlay generative art onto film frames')
    parser.add_argument('--frames', required=True, help='directory holding the rendered frames')
    parser.add_argument('--overlay', required=True, help='directory holding the overlay PNG sequence')
    parser.add_argument('--out', required=True, help='directory to write the composited frames')
    parser.add_argument('--start', type=int, default=0, help='first film frame to process')
    parser.add_argument('--count', type=int, default=0, help='number of frames, 0 means all')
    parser.add_argument('--opacity', type=float, default=1.0, help='overlay opacity 0..1')
    parser.add_argument('--scale', type=float, default=1.0, help='overlay scale relative to the frame')
    parser.add_argument('--mask', default='', help='keep the overlay inside x0,y0,x1,y1 with a soft edge')
    return parser.parse_args()


def main():
    args = parse_args()
    os.makedirs(args.out, exist_ok=True)
    names = sorted(n for n in os.listdir(args.frames) if n.lower().endswith(('.jpg', '.png')))
    overlays = sorted(n for n in os.listdir(args.overlay) if n.lower().endswith('.png'))
    if not overlays:
        raise SystemExit('no overlay frames found in ' + args.overlay)
    limit = args.count if args.count > 0 else len(names)
    written = 0
    for index in range(args.start, min(args.start + limit, len(names))):
        base_path = os.path.join(args.frames, names[index])
        overlay_name = overlays[min(index - args.start, len(overlays) - 1)]
        overlay_path = os.path.join(args.overlay, overlay_name)
        base = Image.open(base_path).convert('RGBA')
        layer = Image.open(overlay_path).convert('RGBA')
        if args.scale != 1.0:
            size = (int(layer.width * args.scale), int(layer.height * args.scale))
            layer = layer.resize(size, Image.LANCZOS)
        if layer.size != base.size:
            layer = layer.resize(base.size, Image.LANCZOS)
        if args.mask:
            x0, y0, x1, y1 = [int(v) for v in args.mask.split(',')]
            mask = Image.new('L', base.size, 0)
            from PIL import ImageDraw
            feather = max(2, int(min(x1 - x0, y1 - y0) * 0.12))
            ImageDraw.Draw(mask).rectangle([x0, y0, x1, y1], fill=255)
            blur = mask.filter(ImageFilter.GaussianBlur(feather))
            alpha = Image.composite(layer.getchannel('A'), Image.new('L', base.size, 0), blur)
            layer.putalpha(alpha)
        if args.opacity < 1.0:
            alpha = layer.getchannel('A').point(lambda v: int(v * args.opacity))
            layer.putalpha(alpha)
        base.alpha_composite(layer)
        base.convert('RGB').save(os.path.join(args.out, names[index]), quality=95)
        written += 1
    print('composited', written, 'frames ->', args.out)


if __name__ == '__main__':
    main()
