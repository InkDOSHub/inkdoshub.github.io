// Layout, master, theme and background behind a .pptx slide.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { num, attr, rid, first, child, parseXml, relMap } = NS.PptxXml;
  const { colorFrom, solidFill, overWhite, gradientCss, parseTheme, parseClrMap } = NS.PptxColors;
  const { buildPlaceholderMap } = NS.PptxPlaceholders;
  const { imageData } = NS.PptxPictures;
  const { parseTree } = NS.PptxTree;

  const THEME_BG_FILLS = new WeakMap();
  // <p:bgRef idx="1001+"> points into the theme's bgFillStyleLst (often a picture); lower indexes use the referenced colour.
  async function themeBackground(bgRef, theme, map, zip) {
    const idx = num(attr(bgRef, "idx"), 0),
      color = colorFrom(bgRef, theme, map) || null;
    if (idx < 1001) return color ? { color, image: null } : null;
    const entry = THEME_BG_FILLS.get(theme),
      fill = entry?.fills?.[idx - 1001];
    if (!fill) return color ? { color, image: null } : null;
    if (fill.localName === "blipFill") {
      const id = rid(first(fill, "blip")),
        rel = id ? entry.rels?.get(id) : null;
      const image = rel && !rel.external ? await imageData(zip, rel.target) : null;
      return { color, image: image?.src || null };
    }
    return { color: solidFill(fill, theme, map) || color, image: null };
  }
  async function backgroundOf(doc, theme, map, rels, zip) {
    const bg = first(doc, "bg");
    if (!bg) return null;
    const bgRef = child(bg, "bgRef");
    if (bgRef) return themeBackground(bgRef, theme, map, zip);
    const bgPr = child(bg, "bgPr");
    if (!bgPr) return null;
    const color = overWhite(solidFill(bgPr, theme, map) || null, child(bgPr, "solidFill")),
      gradient = gradientCss(bgPr, theme, map);
    const blip = first(bgPr, "blip"),
      id = rid(blip),
      rel = id ? rels?.get(id) : null;
    let image = null;
    if (rel && !rel.external) image = await imageData(zip, rel.target);
    return { color, image: image?.src || null, gradient };
  }
  async function themeContext(zip, themePart, cache) {
    const cached = cache.themes.get(themePart);
    if (cached) return cached;
    const z = zip.file(themePart);
    if (!z) return null;
    const themeDoc = parseXml(await z.async("text"), "theme"),
      theme = parseTheme(themeDoc),
      value = Object.freeze({ themeDoc, theme });
    const fillList = first(themeDoc, "bgFillStyleLst");
    THEME_BG_FILLS.set(theme, { fills: fillList ? [...fillList.children] : [], rels: await relMap(zip, themePart) });
    cache.themes.set(themePart, value);
    return value;
  }
  async function masterContext(zip, masterPart, w, h, cache) {
    const cached = cache.masters.get(masterPart);
    if (cached) return cached;
    const z = zip.file(masterPart);
    if (!z) return null;
    const masterDoc = parseXml(await z.async("text"), "slide master"),
      map = parseClrMap(masterDoc),
      mrels = await relMap(zip, masterPart),
      themeRel = [...mrels.values()].find((r) => r.type.endsWith("/theme"));
    let themeDoc = null,
      theme = { colors: {}, major: "Aptos Display", minor: "Aptos" };
    if (themeRel) {
      const shared = await themeContext(zip, themeRel.target, cache);
      if (shared) {
        themeDoc = shared.themeDoc;
        theme = shared.theme;
      }
    }
    const masterMap = buildPlaceholderMap(masterDoc, w, h, theme, map),
      txs = first(masterDoc, "txStyles");
    masterMap.txStyles = {
      title: txs ? child(txs, "titleStyle") : null,
      body: txs ? child(txs, "bodyStyle") : null,
      other: txs ? child(txs, "otherStyle") : null,
    };
    const value = Object.freeze({ masterDoc, themeDoc, theme, map, masterMap, mrels });
    cache.masters.set(masterPart, value);
    return value;
  }
  async function layoutContext(zip, layoutPart, w, h, cache) {
    const cached = cache.layouts.get(layoutPart);
    if (cached) return cached;
    const z = zip.file(layoutPart);
    if (!z) return null;
    const layoutDoc = parseXml(await z.async("text"), "slide layout"),
      lrels = await relMap(zip, layoutPart),
      masterRel = [...lrels.values()].find((r) => r.type.endsWith("/slideMaster"));
    let masterDoc = null,
      themeDoc = null,
      masterMap = new Map(),
      theme = { colors: {}, major: "Aptos Display", minor: "Aptos" },
      map = {},
      mrels = null;
    if (masterRel) {
      const shared = await masterContext(zip, masterRel.target, w, h, cache);
      if (shared) {
        masterDoc = shared.masterDoc;
        themeDoc = shared.themeDoc;
        theme = shared.theme;
        map = shared.map;
        masterMap = shared.masterMap;
        mrels = shared.mrels;
      }
    }
    const layoutMap = buildPlaceholderMap(layoutDoc, w, h, theme, map),
      value = Object.freeze({ layoutDoc, masterDoc, themeDoc, theme, map, layoutMap, masterMap, lrels, mrels });
    cache.layouts.set(layoutPart, value);
    return value;
  }
  async function contextForSlide(zip, slidePart, w, h, cache) {
    const srels = await relMap(zip, slidePart),
      layoutRel = [...srels.values()].find((r) => r.type.endsWith("/slideLayout"));
    let layoutDoc = null,
      masterDoc = null,
      themeDoc = null,
      layoutMap = new Map(),
      masterMap = new Map(),
      theme = { colors: {}, major: "Aptos Display", minor: "Aptos" },
      map = {},
      lrels = null,
      mrels = null;
    if (layoutRel) {
      const shared = await layoutContext(zip, layoutRel.target, w, h, cache);
      if (shared) {
        layoutDoc = shared.layoutDoc;
        masterDoc = shared.masterDoc;
        themeDoc = shared.themeDoc;
        theme = shared.theme;
        map = shared.map;
        layoutMap = shared.layoutMap;
        masterMap = shared.masterMap;
        lrels = shared.lrels;
        mrels = shared.mrels;
      }
    }
    return { srels, layoutDoc, masterDoc, theme, map, layoutMap, masterMap, lrels, mrels };
  }
  // Template decoration: non-placeholder shapes of the layout (and of the master unless showMasterSp="0"), drawn under the slide.
  async function templateDecor(zip, ctx, sd, w, h, cache) {
    if (attr(sd.documentElement, "showMasterSp") === "0" || !ctx.layoutDoc) return [];
    const layoutRel = [...ctx.srels.values()].find((r) => r.type.endsWith("/slideLayout"));
    if (!layoutRel) return [];
    const key = layoutRel.target;
    cache.decor = cache.decor || new Map();
    if (!cache.decor.has(key)) {
      const out = [];
      try {
        const masterRel = ctx.lrels ? [...ctx.lrels.values()].find((r) => r.type.endsWith("/slideMaster")) : null;
        if (attr(ctx.layoutDoc.documentElement, "showMasterSp") !== "0" && ctx.masterDoc && masterRel) {
          const mt = first(ctx.masterDoc, "spTree");
          if (mt)
            out.push(
              ...(await parseTree(
                zip,
                mt,
                ctx.mrels,
                w,
                h,
                ctx.theme,
                ctx.map,
                new Map(),
                new Map(),
                [],
                masterRel.target,
              )),
            );
        }
        const lt = first(ctx.layoutDoc, "spTree");
        if (lt)
          out.push(...(await parseTree(zip, lt, ctx.lrels, w, h, ctx.theme, ctx.map, new Map(), new Map(), [], key)));
      } catch (_) {}
      cache.decor.set(
        key,
        out.filter((o) => o.placeholder == null && o.placeholderIdx == null),
      );
    }
    return JSON.parse(JSON.stringify(cache.decor.get(key))).map((o, i) => ({ ...o, id: "tpl-" + i }));
  }

  NS.PptxSlideContext = Object.freeze({ contextForSlide, backgroundOf, templateDecor });
})(globalThis);
