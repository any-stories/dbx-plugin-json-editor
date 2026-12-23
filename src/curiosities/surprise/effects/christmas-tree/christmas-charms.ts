/**
 * 圣诞树挂饰 SVG
 *
 * 4 个手工绘制的挂饰: 泰迪熊钥匙扣 / 金色铃铛 / 红色圆球 / 姜饼人.
 * 由引擎用 Blob URL 加载为 CanvasTexture, 挂在树上做钟摆摇曳与 3D 深度着色.
 */

export const CHARM_SVGS = [
  // 0: Plush Pink Teddy Keychain
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640">
    <defs>
      <radialGradient id="fur" cx=".39" cy=".28" r=".79"><stop stop-color="#ffd0df"/><stop offset=".58" stop-color="#e89ab6"/><stop offset="1" stop-color="#b76587"/></radialGradient>
      <radialGradient id="cream" cx=".4" cy=".33" r=".76"><stop stop-color="#fff3ed"/><stop offset="1" stop-color="#e8b3bc"/></radialGradient>
      <linearGradient id="gold" x2=".74" y2="1"><stop stop-color="#7b451a"/><stop offset=".19" stop-color="#fff1c1"/><stop offset=".44" stop-color="#b87732"/><stop offset=".68" stop-color="#ffe0a2"/><stop offset="1" stop-color="#87501f"/></linearGradient>
      <linearGradient id="ribbon" x1="0" y1="0" x2=".22" y2="1"><stop stop-color="#d4a36a"/><stop offset=".32" stop-color="#fff1d0"/><stop offset=".64" stop-color="#f7dfb3"/><stop offset="1" stop-color="#bd8c55"/></linearGradient>
      <radialGradient id="eye" cx=".35" cy=".29" r=".76"><stop stop-color="#614335"/><stop offset=".5" stop-color="#291913"/><stop offset="1" stop-color="#100b09"/></radialGradient>
      <filter id="plush" x="-12%" y="-12%" width="124%" height="124%" color-interpolation-filters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency=".42 .23" numOctaves="3" seed="12" result="noise"/>
        <feDisplacementMap in="SourceGraphic" in2="noise" scale="9" xChannelSelector="R" yChannelSelector="G" result="outline"/>
        <feColorMatrix in="noise" type="matrix" values="0 0 0 0 .99 0 0 0 0 .85 0 0 0 0 .91 0 0 0 1.65 0" result="fibers"/>
        <feComposite in="fibers" in2="outline" operator="in" result="texture"/>
        <feBlend in="outline" in2="texture" mode="soft-light"/>
      </filter>
      <path id="link" d="M0-14a10 14 0 1 1 0 28 10 14 0 1 1 0-28Z" fill="none"/>
      <g id="bead"><circle r="11" fill="url(#eye)"/><ellipse cx="-3" cy="-4.5" rx="3.1" ry="2" fill="#fff5e9" opacity=".78"/><circle cx="4.5" cy="4" r="1" fill="#c8926e" opacity=".45"/></g>
    </defs>
    <g fill="none">
      <circle cx="319" cy="69" r="56" stroke="#8b531e" stroke-width="12"/>
      <circle cx="319" cy="68" r="56" stroke="url(#gold)" stroke-width="10"/>
      <path d="M269 52a53 53 0 0 1 91-17M367 45a53 53 0 0 1-8 64" stroke="#fff3ce" stroke-width="1.6" stroke-linecap="round"/>
      <g stroke="#87501f" stroke-width="7"><use href="#link" transform="translate(315 131) rotate(29)"/><use href="#link" transform="translate(309 153) rotate(-14)"/><use href="#link" transform="translate(315 178) rotate(19)"/><use href="#link" transform="translate(310 203) rotate(-19)"/></g>
      <g stroke="url(#gold)" stroke-width="5"><use href="#link" transform="translate(315 130) rotate(29)"/><use href="#link" transform="translate(309 152) rotate(-14)"/><use href="#link" transform="translate(315 177) rotate(19)"/><use href="#link" transform="translate(310 202) rotate(-19)"/></g>
      <path d="M307 253v-25q1-15 13-10 9 4 9 15v19" stroke="url(#ribbon)" stroke-width="13"/>
      <path d="M305 249v-20q0-13 10-12m11 6 3 25" stroke="#fbe4bc" stroke-width="1.3" stroke-dasharray="2 2"/>
    </g>
    <g fill="url(#fur)" filter="url(#plush)">
      <ellipse cx="231" cy="279" rx="47" ry="46"/><ellipse cx="409" cy="279" rx="47" ry="46"/>
      <ellipse cx="319" cy="502" rx="90" ry="99"/>
      <ellipse cx="221" cy="464" rx="47" ry="67" transform="rotate(39 221 464)"/>
      <ellipse cx="419" cy="464" rx="47" ry="67" transform="rotate(-39 419 464)"/>
      <ellipse cx="319" cy="339" rx="128" ry="103"/>
      <ellipse cx="240" cy="553" rx="61" ry="63" transform="rotate(-16 240 553)"/>
      <ellipse cx="400" cy="553" rx="61" ry="63" transform="rotate(16 400 553)"/>
    </g>
    <g fill="url(#cream)" filter="url(#plush)">
      <ellipse cx="239" cy="563" rx="41" ry="44" transform="rotate(-16 239 563)"/>
      <ellipse cx="401" cy="563" rx="41" ry="44" transform="rotate(16 401 563)"/>
      <ellipse cx="320" cy="366" rx="46" ry="39"/>
    </g>
    <use href="#bead" x="272" y="342"/><use href="#bead" x="368" y="342"/>
    <path d="M309 352q11-7 22 0 2 5-7 10-4 4-8 0-9-5-7-10Z" fill="#7d462a" stroke="#60321c" stroke-width=".8"/>
    <path d="m313 353 2 5m2-6 1 7m2-8v8m3-7-1 7m4-6-2 5" stroke="#b77a50" stroke-width="1" stroke-linecap="round"/>
    <path d="M320 362v9m0-1q-7 13-16 5m16-5q7 13 16 5" fill="none" stroke="#794728" stroke-width="2.5" stroke-linecap="round"/>
    <g fill="url(#ribbon)" stroke="#b98b56" stroke-width="1">
      <path d="M314 429q-24 8-76 49l26 32q35-32 61-73Z"/>
      <path d="M327 428q31 18 69 59l-26 25q-28-28-51-76Z"/>
      <path d="M317 420q-27-16-64-24-13-3-17 10l-6 19q-3 13 14 17 37 5 74-9Z"/>
      <path d="M322 420q31-16 65-22 16-3 19 10l5 18q3 12-14 16-38 5-75-9Z"/>
      <path d="M310 418q8-6 18-1 8 4 5 16-2 9-12 8-13 0-14-11-1-8 3-12Z"/>
    </g>
    <g fill="none" stroke="#fff1d6" stroke-width="1.3" opacity=".82">
      <path d="M235 428q8 16 69 5m32 0q55 10 70-5M242 478l22 27m108 2 20-21" stroke-dasharray="2 2"/>
      <path d="M317 419q-5 10 1 18m5-18q-4 11 2 18" stroke-linecap="round"/>
    </g>
  </svg>`,

  // 1: Gold Christmas Bells with Red Bow
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
    <defs>
      <linearGradient id="gold" x2="100%" y2="75%"><stop stop-color="#85531f"/><stop offset=".3" stop-color="#f4ce83"/><stop offset=".49" stop-color="#fff0bf"/><stop offset=".68" stop-color="#bd883d"/><stop offset=".86" stop-color="#e9bf73"/><stop offset="1" stop-color="#986527"/></linearGradient>
      <linearGradient id="red" x2="24%" y2="100%"><stop stop-color="#e93734"/><stop offset=".42" stop-color="#bb151c"/><stop offset="1" stop-color="#720b14"/></linearGradient>
      <g id="bell"><ellipse cy="-55" rx="13" ry="17" fill="none" stroke="url(#gold)" stroke-width="8"/><circle r="54" fill="url(#gold)" stroke="#aa7538" stroke-width="1.2"/><path d="M-52 -2Q0-14 52-2" fill="none" stroke="#926025" stroke-width="9" stroke-linecap="round"/><path d="M-52 -4Q0-16 52-4" fill="none" stroke="url(#gold)" stroke-width="7" stroke-linecap="round"/><path d="M-4 53V31a8 8 0 1 1 8 0v22Z" fill="#492b14" stroke="#f3cd84" stroke-width="1"/></g>
    </defs>
    <path d="M256 269C244 201 215 132 219 79C222 46 237 24 256 24C278 24 291 46 293 80C297 132 269 203 256 269Z" fill="none" stroke="#a3181c" stroke-width="10"/>
    <path d="M256 269C244 201 215 132 219 79C222 46 237 24 256 24C278 24 291 46 293 80C297 132 269 203 256 269Z" fill="none" stroke="#e13b38" stroke-width="2" stroke-dasharray="4 3"/>
    <g fill="none" stroke="url(#gold)" stroke-width="8"><ellipse cx="237" cy="326" rx="13" ry="24" transform="rotate(32 237 326)"/><ellipse cx="275" cy="326" rx="13" ry="24" transform="rotate(-32 275 326)"/></g>
    <use href="#bell" transform="translate(204 396) rotate(19)"/><use href="#bell" transform="translate(308 396) rotate(-19)"/>
    <g fill="url(#red)" stroke="#9c151a"><path d="M256 282Q208 282 123 342l24 6-9 41q82-49 119-92 42 45 115 90l-8-42 24-5q-78-59-131-58Z"/><path d="M254 283q-72-70-105-46l-14 40q-5 22 28 25 48 3 91-19Z"/><path d="M258 283q71-70 105-46l14 40q5 22-28 25-48 3-91-19Z"/><rect x="240" y="264" width="32" height="46" rx="7"/></g>
    <path d="M140 279q16-11 96 4m136-4q-16-11-96 4" fill="none" stroke="#f75c53" stroke-width="2" opacity=".45"/>
  </svg>`,

  // 2: Red Glossy Christmas Bauble
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
    <defs>
      <linearGradient id="gold" x2="100%" y2="75%"><stop stop-color="#85531f"/><stop offset=".3" stop-color="#f4ce83"/><stop offset=".49" stop-color="#fff0bf"/><stop offset=".68" stop-color="#bd883d"/><stop offset=".86" stop-color="#e9bf73"/><stop offset="1" stop-color="#986527"/></linearGradient>
      <radialGradient id="sphere" cx="40%" cy="28%" r="77%"><stop stop-color="#f04b54"/><stop offset=".35" stop-color="#cc1e30"/><stop offset=".74" stop-color="#940f20"/><stop offset="1" stop-color="#5e0914"/></radialGradient>
      <radialGradient id="shine"><stop stop-color="#ff7981" stop-opacity=".66"/><stop offset="1" stop-color="#ff7981" stop-opacity="0"/></radialGradient>
    </defs>
    <path d="M256 269C244 201 215 132 219 79C222 46 237 24 256 24C278 24 291 46 293 80C297 132 269 203 256 269Z" transform="translate(74 9) scale(.71 .57)" fill="none" stroke="#a4722d" stroke-width="4.6"/>
    <path d="M256 269C244 201 215 132 219 79C222 46 237 24 256 24C278 24 291 46 293 80C297 132 269 203 256 269Z" transform="translate(74 9) scale(.71 .57)" fill="none" stroke="#f4cc70" stroke-width="2" stroke-dasharray="3 2"/>
    <circle cx="256" cy="176" r="15" fill="none" stroke="url(#gold)" stroke-width="4"/>
    <circle cx="256" cy="344" r="122" fill="url(#sphere)"/>
    <ellipse cx="202" cy="302" rx="54" ry="48" fill="url(#shine)" transform="rotate(-36 202 302)"/>
    <ellipse cx="316" cy="297" rx="31" ry="49" fill="url(#shine)" opacity=".52" transform="rotate(-34 316 297)"/>
    <path d="M222 200q0-11 13-11h42q13 0 13 11v22q-9 10-17-1-8 12-17 0-8 12-17 0-8 11-17 1Z" fill="url(#gold)" stroke="#aa7633"/>
    <path d="M239 198v22m17-22v22m17-22v22" stroke="#905b25" opacity=".55"/>
  </svg>`,

  // 3: Gingerbread Man Cookie Charm
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
    <defs>
      <linearGradient id="red" x2="24%" y2="100%"><stop stop-color="#e93734"/><stop offset=".42" stop-color="#bb151c"/><stop offset="1" stop-color="#720b14"/></linearGradient>
      <radialGradient id="cookie" cx="42%" cy="37%" r="72%"><stop stop-color="#eab26b"/><stop offset=".72" stop-color="#ca8038"/><stop offset="1" stop-color="#9b5123"/></radialGradient>
      <pattern id="crumbs" width="13" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(17)"><path d="M2 2h1m5 3h.7m2 4h1M4 8h.6" stroke="#8a4823" stroke-linecap="round" opacity=".29"/><path d="M5 1h.6m-3 5h.9m6 4h1" stroke="#ffe0aa" stroke-linecap="round" opacity=".47"/></pattern>
    </defs>
    <path d="M256 191c-35 0-60 29-60 61 0 15 5 29 13 43 4 7 1 10-8 9l-20-2c-24-3-44 11-46 31-2 20 14 33 35 37l17 3c9 2 10 7 7 17-6 20-16 32-24 47-12 23-2 46 19 49 22 4 36-10 46-28l13-23q8-13 16 0l13 23c10 18 24 32 46 28 21-3 31-26 19-49-8-15-18-27-24-47-3-10-2-15 7-17l17-3c21-4 37-17 35-37-2-20-22-34-46-31l-20 2c-9 1-12-2-8-9 8-14 13-28 13-43 0-32-25-61-60-61Z" fill="url(#cookie)" stroke="#a45926" stroke-width="2"/>
    <path d="M256 191c-35 0-60 29-60 61 0 15 5 29 13 43 4 7 1 10-8 9l-20-2c-24-3-44 11-46 31-2 20 14 33 35 37l17 3c9 2 10 7 7 17-6 20-16 32-24 47-12 23-2 46 19 49 22 4 36-10 46-28l13-23q8-13 16 0l13 23c10 18 24 32 46 28 21-3 31-26 19-49-8-15-18-27-24-47-3-10-2-15 7-17l17-3c21-4 37-17 35-37-2-20-22-34-46-31l-20 2c-9 1-12-2-8-9 8-14 13-28 13-43 0-32-25-61-60-61Z" fill="url(#crumbs)"/>
    <path d="M256 191c-35 0-60 29-60 61 0 15 5 29 13 43 4 7 1 10-8 9l-20-2c-24-3-44 11-46 31-2 20 14 33 35 37l17 3c9 2 10 7 7 17-6 20-16 32-24 47-12 23-2 46 19 49 22 4 36-10 46-28l13-23q8-13 16 0l13 23c10 18 24 32 46 28 21-3 31-26 19-49-8-15-18-27-24-47-3-10-2-15 7-17l17-3c21-4 37-17 35-37-2-20-22-34-46-31l-20 2c-9 1-12-2-8-9 8-14 13-28 13-43 0-32-25-61-60-61Z" transform="translate(15 21) scale(.94 .93)" fill="none" stroke="#f9ebd1" stroke-width="5.5" stroke-linejoin="round"/>
    <circle cx="256" cy="207" r="7" fill="#743817"/>
    <path d="M256 269C244 201 215 132 219 79C222 46 237 24 256 24C278 24 291 46 293 80C297 132 269 203 256 269Z" transform="translate(67 4) scale(.74 .75)" fill="none" stroke="#c32225" stroke-width="8"/>
    <path d="M256 269C244 201 215 132 219 79C222 46 237 24 256 24C278 24 291 46 293 80C297 132 269 203 256 269Z" transform="translate(67 4) scale(.74 .75)" fill="none" stroke="#fff0df" stroke-width="7.5" stroke-dasharray="7 7"/>
    <path d="M248 186q13-9 17 0-1 6-14 9" fill="none" stroke="#cf282c" stroke-width="6" stroke-linecap="round"/>
    <g fill="#fff2d8"><circle cx="238" cy="246" r="6"/><circle cx="274" cy="246" r="6"/></g>
    <path d="M235 263q21 26 42 0m-97 49q11 6 1 12t-1 12 0 12-1 13m153-49q-11 6-1 12t1 12 0 12 1 13M178 438q9 9 16 5t13 8 13 6 12 8m102-27q-9 9-16 5t-13 8-13 6-12 8" fill="none" stroke="#fff2d8" stroke-width="5" stroke-linecap="round"/>
    <g fill="url(#red)" stroke="#9e281d"><circle cx="256" cy="335" r="10"/><circle cx="256" cy="376" r="10"/></g>
  </svg>`,
] as const;
