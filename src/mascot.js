// 健康管理のキャラクター「かぶまる」。白・緑・さんご色の3色だけで描く。
import { html } from './html.js';

export const MASCOT_NAME = 'かぶまる';
const EYES = {
  open: html`<g class="k-eyes"><ellipse class="kf-g" cx="45" cy="76" rx="4.2" ry="5.6"/><ellipse class="kf-g" cx="75" cy="76" rx="4.2" ry="5.6"/></g>`,
  smile: html`<path class="k-line" d="M39 78q6-8 12 0M69 78q6-8 12 0"/>`,
  up: html`<ellipse class="kf-g" cx="47" cy="73" rx="4.2" ry="5.6"/><ellipse class="kf-g" cx="77" cy="73" rx="4.2" ry="5.6"/>`,
  worry: html`<ellipse class="kf-g" cx="45" cy="78" rx="4" ry="5"/><ellipse class="kf-g" cx="75" cy="78" rx="4" ry="5"/><path class="k-line thin" d="M37 68l10-4M83 68l-10-4"/>`,
};
const MOUTH = {
  smile: html`<path class="k-line" d="M53 87q7 7 14 0"/>`,
  open: html`<path class="kf-c k-line" d="M51 86h18q-1 12-9 12t-9-12z"/>`,
  small: html`<ellipse class="kf-c k-line thin" cx="60" cy="90" rx="3.6" ry="4.2"/>`,
  wave: html`<path class="k-line" d="M51 91q4.500-5 9 0t9 0"/>`,
};
const ARMS = {
  down: html`<path class="k-line" d="M18 88q-8 4-9 12M102 88q8 4 9 12"/>`,
  wave: html`<path class="k-line" d="M18 88q-8 4-9 12"/><path class="k-line k-wave" d="M102 82q10-4 12-16"/>`,
  up: html`<path class="k-line" d="M18 80q-10-4-12-15M102 80q10-4 12-15"/>`,
  belly: html`<path class="k-line" d="M20 92q8 14 22 13M100 92q-8 14-22 13"/>`,
  hold: html`<path class="k-line" d="M18 88q-8 4-9 12M101 90q5 3 9-1"/>`,
};
const POSES = {
  hello: { eyes: 'open', mouth: 'smile', arms: 'wave' },
  happy: { eyes: 'smile', mouth: 'open', arms: 'up' },
  hungry: { eyes: 'up', mouth: 'small', arms: 'belly' },
  worry: { eyes: 'worry', mouth: 'wave', arms: 'down', extra: html`<path class="kf-g" d="M97 50q7 9 0 12q-7-3 0-12z"/>` },
  eat: { eyes: 'smile', mouth: 'open', arms: 'hold', extra: html`<path class="k-line" d="M112 92V60"/><ellipse class="kf-w k-line" cx="112" cy="52" rx="6.500" ry="9"/>` },
  cook: { eyes: 'open', mouth: 'smile', arms: 'hold', extra: html`<path class="k-line" d="M110 90l3-16"/><path class="kf-g" d="M98 60h32q0 15-16 15t-16-15z"/><circle class="kf-c" cx="109" cy="57" r="4.500"/><circle class="kf-w k-line thin" cx="119" cy="56" r="4"/>` },
  note: { eyes: 'open', mouth: 'smile', arms: 'hold', extra: html`<rect class="kf-w k-line" x="96" y="72" width="30" height="36" rx="4"/><path class="k-line thin" d="M103 83h16M103 97h10"/><path class="k-line thin kc-line" d="M103 90h12"/>` },
  think: { eyes: 'up', mouth: 'smile', arms: 'belly' },
};
export function mascot(pose = 'hello') {
  const p = POSES[pose];
  return html`<svg class="kabu" viewBox="0 0 134 136" role="img" aria-label="${MASCOT_NAME}">
    <g class="k-leaf"><path class="kf-g" d="M59 42C42 38 27 27 27 13C43 12 57 24 61 40z"/><path class="kf-g" d="M61 42C78 38 93 27 93 13C77 12 63 24 59 40z"/><path class="kf-g" d="M60 43C49 30 50 12 60 3C70 12 71 30 60 43z"/></g>
    <path class="k-line" d="M46 116v10M74 116v10"/>${ARMS[p.arms]}
    <path class="kf-w k-line" d="M60 40C90 36 107 54 105 80C103 105 84 119 60 119S17 105 15 80C13 54 30 36 60 40z"/>
    <ellipse class="kf-c" cx="32" cy="88" rx="7" ry="4.600"/><ellipse class="kf-c" cx="88" cy="88" rx="7" ry="4.600"/>
    <g class="k-face">${EYES[p.eyes]}${MOUTH[p.mouth]}</g>${p.extra}</svg>`;
}
/** キャラクターと吹き出し。 */
export const buddy = (pose, text) => html`<div class="buddy">${mascot(pose)}<p>${text}</p></div>`;
