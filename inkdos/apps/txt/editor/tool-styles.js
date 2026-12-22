// The styles of the tools of Text; each tool puts its own in the page when it starts.
window.InkDOS2 = window.InkDOS2 || {};
window.InkDOS2.TxtToolStyles = Object.freeze({
  essentials: `
        .findbar .t1-replace-input {
          width: 170px;
          min-width: 130px;
        }
        .t1-find-action {
          height: 40px;
          min-width: 64px;
          flex: 0 0 auto;
          border: 1px solid var(--txt-line);
          border-radius: 10px;
          background: var(--txt-surface);
          color: var(--txt-text);
          padding: 0 9px;
          font: inherit;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
        }
        .t1-find-action:hover,
        .t1-find-action:focus-visible {
          background: var(--txt-surface-soft);
          outline: none;
        }
        .t1-text-tools {
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.02em;
        }
        .t1-popover {
          position: fixed;
          z-index: 95;
          width: min(320px, calc(100vw - 24px));
          padding: 12px;
          background: var(--txt-surface);
          border: 1px solid var(--txt-line);
          border-radius: 15px;
          box-shadow: 0 18px 48px rgba(15, 23, 42, 0.22);
          display: grid;
          gap: 11px;
        }
        .t1-popover[hidden] {
          display: none !important;
        }
        .t1-popover-row {
          display: grid;
          grid-template-columns: 98px 1fr;
          align-items: center;
          gap: 10px;
        }
        .t1-popover-row > label,
        .t1-popover-label {
          font-size: 12px;
          color: var(--txt-muted);
          font-weight: 700;
        }
        .t1-popover input[type="number"],
        .t1-popover select {
          width: 100%;
          min-height: 36px;
          border: 1px solid var(--txt-line);
          border-radius: 9px;
          background: var(--txt-surface);
          color: var(--txt-text);
          padding: 0 9px;
          font: inherit;
          outline: none;
        }
        .t1-popover input:focus,
        .t1-popover select:focus {
          border-color: #d0ae47;
          box-shadow: 0 0 0 3px rgba(217, 165, 20, 0.12);
        }
        .t1-go-wrap {
          display: grid;
          grid-template-columns: 1fr auto;
          gap: 6px;
        }
        .t1-small-btn {
          min-height: 36px;
          border: 1px solid var(--txt-line);
          border-radius: 9px;
          background: var(--txt-surface-soft);
          color: var(--txt-text);
          padding: 0 11px;
          font: inherit;
          font-weight: 700;
          cursor: pointer;
        }
        .t1-check-row {
          display: flex;
          align-items: center;
          gap: 8px;
          min-height: 34px;
        }
        .t1-check-row input {
          width: 18px;
          height: 18px;
          accent-color: var(--txt-accent-strong);
        }
        .t1-note {
          font-size: 11px;
          line-height: 1.4;
          color: var(--txt-muted);
        }
        .editor-surface.t1-line-numbers #editor {
          padding-left: 86px;
        }
        .t1-line-gutter {
          position: absolute;
          z-index: 2;
          left: 0;
          top: 0;
          bottom: 0;
          width: 58px;
          overflow: hidden;
          border-right: 1px solid var(--txt-line);
          background: var(--txt-surface-soft);
          pointer-events: none;
        }
        .t1-line-layer {
          position: absolute;
          inset: 0;
          will-change: transform;
        }
        .t1-line-number {
          position: absolute;
          left: 0;
          right: 8px;
          text-align: right;
          color: var(--txt-muted);
          font-family: var(--txt-mono);
          font-variant-numeric: tabular-nums;
          user-select: none;
        }
        .t1-line-mirror {
          position: fixed;
          left: -100000px;
          top: 0;
          visibility: hidden;
          pointer-events: none;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
          word-break: normal;
        }
        .t1-line-mirror.no-wrap {
          white-space: pre;
          overflow-wrap: normal;
        }
        .t1-line-mirror-row {
          display: block;
          min-height: 1.5em;
          white-space: inherit;
          overflow-wrap: inherit;
          word-break: inherit;
        }
        @media (max-width: 640px) {
          .findbar .t1-replace-input {
            width: 145px;
            min-width: 120px;
          }
          .t1-find-action {
            height: 38px;
            min-width: 58px;
            padding: 0 7px;
          }
          .t1-popover {
            left: 12px !important;
            right: 12px !important;
            top: auto !important;
            bottom: calc(var(--safe-b) + 42px);
            width: auto;
          }
          .editor-surface.t1-line-numbers #editor {
            padding-left: 68px;
          }
          .t1-line-gutter {
            width: 48px;
          }
        }
        @media (min-width: 900px) and (pointer: fine) {
          .t1-find-action {
            height: 32px;
            border-radius: 8px;
            font-size: 11px;
          }
          .t1-popover {
            width: 300px;
          }
          .t1-popover input[type="number"],
          .t1-popover select,
          .t1-small-btn {
            min-height: 34px;
          }
        }
      `,
  xmlTools: `
        .t2-xml-btn {
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.02em;
        }
        .t2-popover {
          position: fixed;
          z-index: 96;
          width: min(320px, calc(100vw - 24px));
          padding: 12px;
          background: var(--txt-surface);
          border: 1px solid var(--txt-line);
          border-radius: 15px;
          box-shadow: 0 18px 48px rgba(15, 23, 42, 0.22);
          display: grid;
          gap: 9px;
        }
        .t2-popover[hidden] {
          display: none !important;
        }
        .t2-action {
          min-height: 38px;
          border: 1px solid var(--txt-line);
          border-radius: 10px;
          background: var(--txt-surface-soft);
          color: var(--txt-text);
          padding: 0 11px;
          font: inherit;
          font-weight: 700;
          text-align: left;
          cursor: pointer;
        }
        .t2-action:hover,
        .t2-action:focus-visible {
          outline: none;
          background: var(--txt-surface);
        }
        .t2-note {
          font-size: 11px;
          line-height: 1.45;
          color: var(--txt-muted);
        }
        .t2-view {
          position: absolute;
          z-index: 3;
          inset: 0;
          margin: 0;
          padding: 40px 54px 48px;
          overflow: auto;
          background: var(--txt-surface);
          color: var(--txt-text);
          font-family: var(--txt-mono);
          font-size: var(--text-size, 16px);
          line-height: 1.5;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
          tab-size: 4;
        }
        .t2-view[hidden] {
          display: none !important;
        }
        .t2-view.no-wrap {
          white-space: pre;
          overflow-wrap: normal;
        }
        .t2-x-tag {
          color: #7a45a3;
        }
        .t2-x-attr {
          color: #9a5f00;
        }
        .t2-x-value {
          color: #176b28;
        }
        .t2-x-comment {
          color: var(--txt-muted);
          font-style: italic;
        }
        .t2-x-cdata {
          color: #0b6b7a;
        }
        .t2-x-decl {
          color: #6b4f00;
        }
        .t2-tree {
          white-space: normal;
          font-family: var(--txt-mono);
        }
        .t2-tree details {
          margin-left: 18px;
        }
        .t2-tree > details {
          margin-left: 0;
        }
        .t2-tree summary {
          cursor: pointer;
          min-height: 24px;
        }
        .t2-tree-node {
          color: #7a45a3;
        }
        .t2-tree-attrs {
          color: #9a5f00;
        }
        .t2-tree-text {
          margin-left: 20px;
          color: var(--txt-text);
          white-space: pre-wrap;
        }
        .t2-tree-meta {
          color: var(--txt-muted);
          font-style: italic;
        }
        html[data-theme="dark"] .t2-x-tag,
        html[data-theme="dark"] .t2-tree-node {
          color: #c9a4f0;
        }
        html[data-theme="dark"] .t2-x-attr,
        html[data-theme="dark"] .t2-tree-attrs {
          color: #f0c36a;
        }
        html[data-theme="dark"] .t2-x-value {
          color: #8fd69c;
        }
        html[data-theme="dark"] .t2-x-cdata {
          color: #7bd5df;
        }
        html[data-theme="dark"] .t2-x-decl {
          color: #e8cf7b;
        }
        @media (max-width: 640px) {
          .t2-popover {
            left: 12px !important;
            right: 12px !important;
            top: auto !important;
            bottom: calc(var(--safe-b) + 42px);
            width: auto;
          }
          .t2-view {
            padding: 24px 20px 34px;
          }
        }
        @media (min-width: 900px) and (pointer: fine) {
          .t2-popover {
            width: 300px;
          }
          .t2-action {
            min-height: 34px;
          }
          .t2-view {
            padding: 34px 48px 42px;
          }
        }
      `,
});
