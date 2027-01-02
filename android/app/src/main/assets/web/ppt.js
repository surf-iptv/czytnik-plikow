/*
 * Stare prezentacje PowerPoint 97–2003 (.ppt, .pps). Plik czyta biblioteka lib/ppt (Apache 2.0) i oddaje slajdy
 * jako SVG w postaci tekstu. Treść jest obca, więc do strony trafia tylko to, co przejdzie przez listę dozwolonych elementów.
 */
'use strict';

const Ppt = {
  TAGS: new Set(('svg g defs rect path circle ellipse line polyline polygon image text tspan title desc use symbol marker pattern clipPath mask '
    + 'linearGradient radialGradient stop filter feOffset feFlood feComposite feMerge feMergeNode feComponentTransfer feFuncR feFuncG feFuncB feFuncA '
    + 'feGaussianBlur feColorMatrix feBlend feDropShadow feMorphology foreignObject div span p br a b i u s sub sup ul ol li table tbody tr td').split(' ')),

  clean(markup) {
    const root = new DOMParser().parseFromString(markup, 'text/html').body;
    for (const e of [...root.querySelectorAll('*')]) {
      if (!this.TAGS.has(e.localName)) { e.remove(); continue; }
      for (const { name, value } of [...e.attributes]) {
        const n = name.toLowerCase();
        let ok = !n.startsWith('on');
        if (n === 'href' || n === 'xlink:href' || n === 'src') {
          ok = value.startsWith('#') || (e.localName === 'a' ? /^(https?|mailto|tel):/i.test(value) : /^(blob:|data:image\/(png|jpeg|gif|bmp|webp)[;,])/i.test(value));
        } else if (/url\s*\(/i.test(value)) {
          ok = !/url\s*\(\s*(?!["']?#)/i.test(value); // tylko odwołania wewnątrz slajdu
        }
        if (!ok) e.removeAttribute(name);
      }
    }
    return root.firstElementChild;
  },

  async load(data, progress) {
    const { parsePpt, renderSlide } = await import('./lib/ppt/pptjs.mjs');
    let doc;
    try {
      doc = parsePpt(new Uint8Array(data));
    } catch (e) {
      if (/encrypt|password/i.test(`${e.code} ${e.message}`)) throw Object.assign(new Error('Prezentacja jest chroniona hasłem'), { locked: true });
      throw e;
    }
    const { width, height } = doc.size, slides = [];
    for (let i = 0; i < doc.slides.length; i++) {
      const s = doc.slides[i];
      const el = h('div', { class: 'slide', style: `width:${width}px;height:${height}px` });
      try {
        const svg = this.clean(renderSlide(doc, i).html);
        if (svg) el.append(svg);
      } catch (e) {
        console.error(e);
        el.append(h('div', { class: 'ph-box', text: 'Nie udało się pokazać tego slajdu' }));
      }
      const notes = (s.notes || []).map((n) => (n.paragraphs || []).map((p) => (p.runs || []).map((r) => r.text || '').join('')).join('\n')).join('\n').trim();
      slides.push({ el, notes, hidden: !!s.hidden });
      progress((i + 1) / doc.slides.length);
      if (i % 5 === 4) await new Promise((r) => setTimeout(r));
    }
    return { width, height, slides };
  },
};
