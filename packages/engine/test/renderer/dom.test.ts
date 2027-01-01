// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { el, mapMarkup, sceneCss } from '../../src/renderer/dom.js';
import { themeFor } from '../../src/renderer/theme.js';
import { TILE_SOURCES } from '../../src/tilesources.js';

describe('sceneCss', () => {
  it.for([
    { style: 'satellite', want: ['saturate(1.06) contrast(1.03)', '#0b0e14', '#e87f54'] },
    { style: 'topo', want: ['none', '#eae5da', '#e87f54'] },
  ] as const)('renders the $style look', ({ style, want }) => {
    const css = sceneCss(TILE_SOURCES[style], themeFor(style), 768, 768, 1, 'scene-scope-1');
    for (const fragment of want) expect(css).toContain(fragment);
  });

  it('sizes the drone disc and HUD from the frame scale', () => {
    const css = sceneCss(TILE_SOURCES.satellite, themeFor('satellite'), 768, 768, 2, 'scene-scope-1');
    expect(css).toContain('width: 92px');
    expect(css).toContain('font-size: 28px');
  });

  it('keeps the map frame canvas-sized for the export', () => {
    const css = sceneCss(TILE_SOURCES.satellite, themeFor('satellite'), 1920, 1080, 1, 'scene-scope-1');
    expect(css).toContain(
      'position: absolute; left: 0; top: 0; width: 1920px; height: 1080px;',
    );
    expect(css).toContain('animation: none !important');
  });

  it('paints the un-tiled map field in the style background (#167)', () => {
    for (const [style, bg] of [
      ['satellite', '#0b0e14'],
      ['topo', '#eae5da'],
    ] as const) {
      const css = sceneCss(TILE_SOURCES[style], themeFor(style), 768, 768, 1, 'scene-scope-1');
      expect(css).toMatch(new RegExp(`#map \\{[^}]*background: ${bg};`));
    }
  });

  it('scopes every rule to its scene host so two scenes cannot cross-style', () => {
    const css = sceneCss(TILE_SOURCES.satellite, themeFor('satellite'), 768, 768, 1, 'scene-scope-1');
    const selectors = css
      .split('}')
      .map((block) => block.split('{')[0].trim())
      .filter((selector) => selector.length > 0);
    expect(selectors.length).toBeGreaterThan(5);
    for (const selector of selectors) expect(selector.startsWith('.scene-scope-1')).toBe(true);
  });

  it('keeps #attr text and links >= 4.5:1 over white map tiles (#409)', () => {
    const css = sceneCss(TILE_SOURCES.topo, themeFor('topo'), 768, 768, 1, 'scene-scope-1');
    const attrBlock = /\.scene-scope-1 #attr \{([^}]*)\}/.exec(css)?.[1] ?? '';
    const linkBlock = /\.scene-scope-1 #attr a \{([^}]*)\}/.exec(css)?.[1] ?? '';
    const parseRgba = (decl: string): [number, number, number, number] => {
      const m = /rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/.exec(decl);
      if (!m) throw new Error(`missing rgba in ${decl}`);
      return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
    };
    const over = (fg: [number, number, number, number], bg: [number, number, number]): [number, number, number] =>
      [0, 1, 2].map((i) => fg[3] * fg[i] + (1 - fg[3]) * bg[i]) as [number, number, number];
    const contrast = (c1: [number, number, number], c2: [number, number, number]): number => {
      const lum = (rgb: [number, number, number]) => {
        const [r, g, b] = rgb.map((v) => {
          const s = v / 255;
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const [l1, l2] = [lum(c1), lum(c2)];
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const bgRgba = parseRgba(/background:\s*([^;]+);/.exec(attrBlock)?.[1] ?? '');
    const fgRgba = parseRgba(/color:\s*([^;]+);/.exec(attrBlock)?.[1] ?? '');
    const linkRgba = parseRgba(/color:\s*([^;]+);/.exec(linkBlock)?.[1] ?? '');
    const compositedBg = over(bgRgba, [255, 255, 255]);
    expect(contrast(over(fgRgba, compositedBg), compositedBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(over(linkRgba, compositedBg), compositedBg)).toBeGreaterThanOrEqual(4.5);
  });

  it('switches chip CSS to a light surface for dark trail colors while keeping the core accent', () => {
    const darkTrailCss = sceneCss(
      TILE_SOURCES.satellite,
      themeFor('satellite', '#1a237e'),
      768,
      768,
      1,
      'scene-scope-1',
    );
    expect(darkTrailCss).toContain('background: rgba(248,250,252,0.92);');
    expect(darkTrailCss).toContain('color: #0e131c;');
    expect(darkTrailCss).toContain('border: 1px solid rgba(14,19,28,0.18);');
    expect(darkTrailCss).toContain('inset 3px 0 0 rgba(26,35,126,1)');
    expect(darkTrailCss).toMatch(/\.chip \.label \{[^}]*color: rgba\(26,35,126,1\);/);

    for (const trailColor of [null, '#41f0ff'] as const) {
      const css = sceneCss(
        TILE_SOURCES.satellite,
        themeFor('satellite', trailColor),
        768,
        768,
        1,
        'scene-scope-1',
      );
      expect(css).toContain('background: rgba(14,19,28,0.9);');
      expect(css).toContain('color: #ffffff;');
      expect(css).toContain('border: 1px solid rgba(255,255,255,0.20);');
    }
  });

  it('scales only HUD chip CSS rules when hudScale changes', () => {
    const base = sceneCss(TILE_SOURCES.satellite, themeFor('satellite'), 768, 768, 1, 'scene-scope-1');
    const scaled = sceneCss(TILE_SOURCES.satellite, themeFor('satellite'), 768, 768, 1, 'scene-scope-1', 1.5);

    expect(scaled).toContain('top: 21px; left: 21px;');
    expect(scaled).toContain('font-size: 21px;');
    expect(scaled).toContain('width: 24px; height: 24px;');
    expect(scaled).toContain('inset 5px 0 0 #e87f54');

    const block = (css: string, selector: string) =>
      new RegExp(`\\.scene-scope-1 ${selector} \\{([^}]*)\\}`).exec(css)?.[1];
    expect(block(scaled, '\\.drone-wrap')).toBe(block(base, '\\.drone-wrap'));
    expect(block(scaled, '#attr')).toBe(block(base, '#attr'));
    expect(block(scaled, '#scalebar')).toBe(block(base, '#scalebar'));
    expect(block(scaled, '#scaletext')).toBe(block(base, '#scaletext'));
    expect(block(scaled, '#scaleline')).toBe(block(base, '#scaleline'));
  });

  it('positions #hud across all six frame anchors with horizontal centers, right alignment, and bottom clearance', () => {
    const hudBlock = (pos: Parameters<typeof sceneCss>[7], hudScale = 1) => {
      const css = sceneCss(
        TILE_SOURCES.satellite,
        themeFor('satellite'),
        768,
        768,
        1,
        'scene-scope-1',
        hudScale,
        pos,
      );
      return /\.scene-scope-1 #hud \{([^}]*)\}/.exec(css)?.[1] ?? '';
    };

    const topLeft = hudBlock('top-left');
    expect(topLeft).toContain('top: 14px; left: 14px;');
    expect(topLeft).toContain('flex-direction: column; align-items: flex-start;');

    const topCenter = hudBlock('top-center');
    expect(topCenter).toContain('top: 14px; left: 50%; transform: translateX(-50%);');
    expect(topCenter).toContain('flex-direction: row; align-items: center; justify-content: center;');

    const topRight = hudBlock('top-right');
    expect(topRight).toContain('top: 14px; right: 14px;');
    expect(topRight).toContain('flex-direction: column; align-items: flex-end;');

    const bottomLeft = hudBlock('bottom-left');
    expect(bottomLeft).toContain('bottom: 44px; left: 14px;');
    expect(bottomLeft).toContain('flex-direction: column; align-items: flex-start;');

    const bottomCenter = hudBlock('bottom-center');
    expect(bottomCenter).toContain('bottom: 44px; left: 50%; transform: translateX(-50%);');
    expect(bottomCenter).toContain('flex-direction: row; align-items: center; justify-content: center;');

    const bottomRight = hudBlock('bottom-right');
    expect(bottomRight).toContain('bottom: 44px; right: 14px;');
    expect(bottomRight).toContain('flex-direction: column; align-items: flex-end;');
  });
});

describe('mapMarkup', () => {
  it('omits the HUD block when the chips mount outside the frame', () => {
    const markup = mapMarkup(null, 'attr');
    expect(markup).not.toContain('id="hud"');
    expect(markup).not.toContain('chip-alt');
    expect(markup).toContain('id="attr"');
    expect(markup).toContain('id="map-frame"');
  });

  it('omits the attribution block when credits mount outside the frame', () => {
    const markup = mapMarkup({ heading: true, alt: false, speed: false }, null);
    expect(markup).not.toContain('id="attr"');
    expect(markup).toContain('id="hud"');
    expect(markup).toContain('id="scalebar"');
  });

  it('carries the renderer DOM contract', () => {
    const markup = mapMarkup({ heading: true, alt: true, speed: true }, 'Test Attribution');
    for (const id of [
      'map-frame', 'map', 'vignette', 'hud', 'chip-heading', 'chip-alt', 'chip-speed',
      'attr', 'scalebar', 'scaletext', 'scaleline',
    ]) {
      expect(markup).toContain(`id="${id}"`);
    }
    expect(markup).toContain('Test Attribution');
  });

  it('emits the heading pill the export owes the preview (#283 regression)', () => {
    const markup = mapMarkup({ heading: true, alt: false, speed: false }, 'attr');
    expect(markup).toContain('id="chip-heading"');
    expect(markup).toContain('<span class="label">HDG</span>');
    expect(markup).toContain('<span class="chip-arrow"><svg viewBox="0 0 24 24"');
    expect(markup).toContain('<span class="num">--</span>');
  });

  it('omits the arrow slot when headingFormat is degrees', () => {
    const markup = mapMarkup({ heading: true, alt: false, speed: false }, 'attr', 'degrees');
    expect(markup).toContain('id="chip-heading"');
    expect(markup).toContain('<span class="label">HDG</span>');
    expect(markup).not.toContain('chip-arrow');
    expect(markup).toContain('<span class="num">--</span>');
  });

  it('stacks the pills HDG, ALT, SPD in export order (#283)', () => {
    const markup = mapMarkup({ heading: true, alt: true, speed: true }, 'attr');
    const order = ['chip-heading', 'chip-alt', 'chip-speed'].map(
      (id) => markup.indexOf(`id="${id}"`),
    );
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it.for([
    { name: 'heading only', hud: { heading: true, alt: false, speed: false }, want: ['chip-heading'] },
    { name: 'all chips', hud: { heading: true, alt: true, speed: true }, want: ['chip-heading', 'chip-alt', 'chip-speed'] },
    { name: 'no chips', hud: { heading: false, alt: false, speed: false }, want: [] },
  ])('renders $name', ({ hud, want }) => {
    const markup = mapMarkup(hud, 'attr');
    for (const id of want) expect(markup).toContain(`id="${id}"`);
    if (!hud.heading) expect(markup).not.toContain('id="chip-heading"');
    if (!hud.alt) expect(markup).not.toContain('id="chip-alt"');
    if (!hud.speed) expect(markup).not.toContain('id="chip-speed"');
  });
});

describe('el', () => {
  it('returns the element the renderer DOM contract guarantees', () => {
    const root = document.createElement('div');
    root.innerHTML = '<span id="x">hi</span>';
    expect(el<HTMLElement>(root, '#x').textContent).toBe('hi');
  });

  it('throws a plain error when the element is missing', () => {
    const root = document.createElement('div');
    expect(() => el(root, '#gone')).toThrow('renderer element missing: #gone');
  });
});
