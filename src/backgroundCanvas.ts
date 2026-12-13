import gsap from "gsap";

const { mapRange, clamp, interpolate } = gsap.utils;

interface Dude {
  position: {
    mobile: {
      x: number;
      y: number;
    };
    desktop: {
      x: number;
      y: number;
    };
  };
  radius: {
    mobile: number;
    desktop: number;
  };
}

// const DUDES: Dude[] = [
//   // Yellow circle
//   {
//     position: {
//       mobile: { x: 40, y: 185 },
//       desktop: { x: 296, y: 303 },
//     },
//     radius: { mobile: 82, desktop: 129 },
//   },
//   // Blue square
//   {
//     position: {
//       mobile: { x: 28, y: 621 },
//       desktop: { x: 247, y: 663 },
//     },
//     radius: { mobile: 83, desktop: 99 },
//   },
//   // Blue triangle
//   {
//     position: {
//       mobile: { x: 412, y: 207 },
//       desktop: { x: 1342, y: 295 },
//     },
//     radius: { mobile: 86, desktop: 140 },
//   },
//   // Red square
//   {
//     position: {
//       mobile: { x: 424, y: 622 },
//       desktop: { x: 1438, y: 767 },
//     },
//     radius: { mobile: 88, desktop: 131 },
//   },
//   // Pink dot (deco), no mobile counterpart
//   {
//     position: {
//       mobile: { x: 1590, y: 521 },
//       desktop: { x: 1590, y: 521 },
//     },
//     radius: { mobile: 48, desktop: 48 },
//   },
//   // Brown triangle (deco)
//   {
//     position: {
//       mobile: { x: 326, y: 881 },
//       desktop: { x: 508, y: 836 },
//     },
//     radius: { mobile: 41, desktop: 71 },
//   },
//   // Red circle, no mobile counterpart: just off the left edge
//   {
//     position: {
//       mobile: { x: -78, y: 1086 },
//       desktop: { x: 259, y: 1294 },
//     },
//     radius: { mobile: 78, desktop: 121 },
//   },
//   // Brown square, no mobile counterpart: just off the right edge
//   {
//     position: {
//       mobile: { x: 513, y: 1251 },
//       desktop: { x: 1481, y: 1595 },
//     },
//     radius: { mobile: 73, desktop: 113 },
//   },
//   // Blue dot (deco)
//   {
//     position: {
//       mobile: { x: -1, y: 1587 },
//       desktop: { x: 331, y: 2155 },
//     },
//     radius: { mobile: 49, desktop: 49 },
//   },
//   // Yellow triangle (deco), no mobile counterpart: just off the right edge
//   {
//     position: {
//       mobile: { x: 486, y: 1975 },
//       desktop: { x: 1525, y: 2765 },
//     },
//     radius: { mobile: 46, desktop: 71 },
//   },
//   // Pink circle
//   {
//     position: {
//       mobile: { x: 18, y: 2539 },
//       desktop: { x: 253, y: 3653 },
//     },
//     radius: { mobile: 76, desktop: 118 },
//   },
//   // Red triangle
//   {
//     position: {
//       mobile: { x: 418, y: 2896 },
//       desktop: { x: 1462, y: 4403 },
//     },
//     radius: { mobile: 87, desktop: 147 },
//   },
//   // Yellow square
//   {
//     position: {
//       mobile: { x: 30, y: 3405 },
//       desktop: { x: 272, y: 4705 },
//     },
//     radius: { mobile: 100, desktop: 150 },
//   },
// ];

export const DUDES_V2: Dude[] = [
  // Pink arch
  {
    position: {
      mobile: { x: 34, y: 202 },
      desktop: { x: 304, y: 280 },
    },
    radius: { mobile: 84, desktop: 136 },
  },
  // Green blob
  {
    position: {
      mobile: { x: 410, y: 175 },
      desktop: { x: 1428, y: 270 },
    },
    radius: { mobile: 87, desktop: 144 },
  },
  // Yellow star (deco), no mobile counterpart: just off the right edge
  {
    position: {
      mobile: { x: 467, y: 529 },
      desktop: { x: 1353, y: 657 },
    },
    radius: { mobile: 27, desktop: 57 },
  },
  // Blue flower
  {
    position: {
      mobile: { x: 27, y: 616 },
      desktop: { x: 279, y: 755 },
    },
    radius: { mobile: 83, desktop: 125 },
  },
  // Orange flower
  {
    position: {
      mobile: { x: 410, y: 626 },
      desktop: { x: 1446, y: 965 },
    },
    radius: { mobile: 84, desktop: 133 },
  },
  // Yellow star (deco)
  {
    position: {
      mobile: { x: 99, y: 860 },
      desktop: { x: 401, y: 1163 },
    },
    radius: { mobile: 27, desktop: 57 },
  },
  // Pink blob, no mobile counterpart: just off the right edge
  {
    position: {
      mobile: { x: 523, y: 1171 },
      desktop: { x: 1469, y: 1499 },
    },
    radius: { mobile: 83, desktop: 134 },
  },
  // Green notched block, no mobile counterpart: just off the left edge
  {
    position: {
      mobile: { x: -84, y: 1224 },
      desktop: { x: 270, y: 1581 },
    },
    radius: { mobile: 84, desktop: 136 },
  },
  // Yellow star (deco)
  {
    position: {
      mobile: { x: 345, y: 1588 },
      desktop: { x: 1398, y: 2145 },
    },
    radius: { mobile: 27, desktop: 57 },
  },
  // Yellow star (deco), no mobile counterpart: just off the left edge
  {
    position: {
      mobile: { x: -27, y: 1961 },
      desktop: { x: 319, y: 2702 },
    },
    radius: { mobile: 27, desktop: 58 },
  },
  // Blue flower (large)
  {
    position: {
      mobile: { x: 423, y: 2562 },
      desktop: { x: 1449, y: 3601 },
    },
    radius: { mobile: 86, desktop: 152 },
  },
  // Orange arch
  {
    position: {
      mobile: { x: 19, y: 2945 },
      desktop: { x: 269, y: 4261 },
    },
    radius: { mobile: 84, desktop: 156 },
  },
  // Yellow star (deco)
  {
    position: {
      mobile: { x: 301, y: 3433 },
      desktop: { x: 1395, y: 4849 },
    },
    radius: { mobile: 27, desktop: 57 },
  },
];

const VERTICAL_PADDING = 0.25;
const MAX_DPR = 2;

// Width the mobile and desktop version of designs in Figma
const MIN_SCREEN_WIDTH = 440;
const MAX_SCREEN_WIDTH = 1728;

class BackgroundCanvas {
  wrapperEl: HTMLDivElement;
  canvasEl: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;

  // Canvas size in CSS pixels, i.e. drawing coordinates.
  width = 0;
  height = 0;

  constructor() {
    this.render = this.render.bind(this);

    this.wrapperEl = document.createElement("div");
    this.canvasEl = document.createElement("canvas");
    this.ctx = this.canvasEl.getContext("2d")!;

    this.canvasEl.classList.add("background-canvas");
    this.wrapperEl.appendChild(this.canvasEl);
    this.wrapperEl.classList.add("background-canvas-wrapper");
    document.body.appendChild(this.wrapperEl);
  }

  setSize() {
    const dpr = Math.min(devicePixelRatio, MAX_DPR);
    this.width = innerWidth;
    this.height = Math.round(innerHeight * (1 + VERTICAL_PADDING * 2));

    this.canvasEl.width = Math.round(this.width * dpr);
    this.canvasEl.height = Math.round(this.height * dpr);
    this.canvasEl.style.width = `${this.width}px`;
    this.canvasEl.style.height = `${this.height}px`;

    // Resizing the canvas resets the context state, so re-apply the scale each time
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  onResize() {
    this.setSize();
  }

  render() {
    // Canvas top edge in document coordinates. Rounded once and shared by the
    // transform and the drawing so they can't drift apart.
    const top = Math.round(scrollY - innerHeight * VERTICAL_PADDING);

    this.canvasEl.style.transform = `translate(0px, ${top}px)`;

    this.ctx.clearRect(0, 0, this.width, this.height);

    const t = mapRange(
      MIN_SCREEN_WIDTH,
      MAX_SCREEN_WIDTH,
      0,
      1,
      clamp(MIN_SCREEN_WIDTH, MAX_SCREEN_WIDTH, window.innerWidth),
    );

    for (const dude of DUDES_V2) {
      this.ctx.beginPath();
      const x = interpolate(dude.position.mobile.x, dude.position.desktop.x, t);
      const y = interpolate(dude.position.mobile.y, dude.position.desktop.y, t);
      const radius = interpolate(dude.radius.mobile, dude.radius.desktop, t);

      this.ctx.arc(x, y - top, radius, 0, Math.PI * 2);
      this.ctx.stroke();
    }

    requestAnimationFrame(this.render);
  }
}

export const BACKGROUND_CANVAS = new BackgroundCanvas();
