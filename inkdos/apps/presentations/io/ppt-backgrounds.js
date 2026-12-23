// Background of a slide of an old PowerPoint file: colour, gradient or picture.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { u32 } = NS.PptBytes;
  const { descendants, ES, children, officeProps, diag } = NS.PptRecords;
  const { officeColor, legacyGradient } = NS.PptGeometry;
  const { dataUrl } = NS.PptPictures;

  function backgroundGradientFromContainer(container) {
    if (!container) return null;
    for (const sp of descendants(container, (r) => r.type === ES.SpContainer, [])) {
      const own = children(sp);
      if (own.find((r) => r.type === ES.ClientAnchor) || groupChildSp(own)) continue;
      const props = officeProps(own.find((r) => r.type === ES.Opt)),
        ft = props[0x0180]?.value ?? 0;
      if (ft >= 4 && ft <= 8) {
        const fill = props[0x0181] ? officeColor(props[0x0181].value, "#ffffff") : "#ffffff",
          g = legacyGradient(props, fill);
        return `linear-gradient(${g.angle}deg,${g.stops.map((x) => `${x.color} ${x.pos}%`).join(",")})`;
      }
      if (props[0x0181] || props[0x0183]) return null;
    }
    return null;
  }
  function groupChildSp(own) {
    const sp = own.find((r) => r.type === ES.Sp);
    return !!(sp && sp.data && sp.data.length >= 8 && u32(sp.data, 4) & 0x2);
  }
  function backgroundImageFromContainer(container, pictures) {
    if (!container) return null;
    for (const sp of descendants(container, (r) => r.type === ES.SpContainer, [])) {
      const own = children(sp);
      if (own.find((r) => r.type === ES.ClientAnchor) || groupChildSp(own)) continue;
      const props = officeProps(own.find((r) => r.type === ES.Opt)),
        ft = props[0x0180]?.value ?? 0,
        pic = (ft === 2 || ft === 3) && props[0x0186]?.value ? pictures[props[0x0186].value - 1] : null;
      if (pic) {
        diag("fills", "background picture");
        return dataUrl(pic);
      }
      if (props[0x0181] || props[0x0183]) return null;
    }
    return null;
  }
  // The background shape carries Sp fBackground (0x400): its fillColor, white by default (MS-ODRAW); fillBackColor only
  // colours a pattern fill. Files without a flagged background shape keep the earlier anchorless-shape scan.
  function backgroundColorFromContainer(container) {
    for (const sp of descendants(container, (r) => r.type === ES.SpContainer, [])) {
      const own = children(sp),
        shape = own.find((r) => r.type === ES.Sp);
      if (!shape || !shape.data || shape.data.length < 8 || !(u32(shape.data, 4) & 0x400)) continue;
      const props = officeProps(own.find((r) => r.type === ES.Opt)),
        ft = props[0x0180]?.value ?? 0;
      if (props[0x0181]) return officeColor(props[0x0181].value, "#ffffff");
      if (ft === 1 && props[0x0183]) return officeColor(props[0x0183].value, "#ffffff");
      return "#ffffff";
    }
    for (const sp of descendants(container, (r) => r.type === ES.SpContainer, [])) {
      const own = children(sp),
        anchor = own.find((r) => r.type === ES.ClientAnchor);
      if (anchor || groupChildSp(own)) continue;
      const props = officeProps(own.find((r) => r.type === ES.Opt));
      if (props[0x0181]) return officeColor(props[0x0181].value, "#ffffff");
      if (props[0x0183]) return officeColor(props[0x0183].value, "#ffffff");
    }
    return null;
  }

  NS.PptBackgrounds = Object.freeze({
    backgroundColorFromContainer,
    backgroundGradientFromContainer,
    backgroundImageFromContainer,
  });
})(globalThis);
