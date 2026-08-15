(function () {
  "use strict";

  function getStageIndex(total, thresholds) {
    let stage = 0;
    for (let i = thresholds.length - 1; i >= 0; i--) {
      if (total >= thresholds[i]) {
        stage = i;
        break;
      }
    }
    return stage;
  }

  function renderPlant({
    container,
    labelEl,
    subEl,
    total,
    nameLabels = [
      "Seed",
      "Sprout",
      "Bonsai Sapling",
      "Young Bonsai",
      "Shaped Bonsai",
      "Mature Bonsai",
      "Blossoming Bonsai",
      "Masterpiece Bonsai",
    ],
    thresholds = [0, 1, 2, 4, 6, 8, 10, 11],
    getNextPlantStage = null,
  }) {
    if (!container) return;

    const stage = getStageIndex(total, thresholds);
    const moss = "var(--moss)";
    const dmoss = "var(--dmoss)";
    const clay = "var(--clay)";
    const amber = "var(--amber)";

    // Unique ids to prevent SVG gradient/filter collisions
    const uid = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
    const leafGradId = `leafGrad-${uid}`;
    const leafGradLightId = `leafGradLight-${uid}`;
    const potGradId = `potGrad-${uid}`;
    const soilGradId = `soilGrad-${uid}`;
    const barkGradId = `barkGrad-${uid}`;
    const blossomGradId = `blossomGrad-${uid}`;
    const softGlowId = `softGlow-${uid}`;

    /**
     * Sculpted Bonsai Needle Cloud Pad
     */
    const bonsaiCloud = (x, y, scale, rotate, delay = "0s", tone = "base") => {
      const fill = tone === "light" ? `url(#${leafGradLightId})` : `url(#${leafGradId})`;
      return `
        <g transform="translate(${x} ${y}) rotate(${rotate}) scale(${scale})">
          <g class="leaf-pop" style="animation-delay:${delay};">
            <!-- Cloud Base Foliage Pad -->
            <path
              d="M -30 0 
                 C -35 -12, -22 -24, -10 -22 
                 C -5 -30, 8 -30, 15 -22 
                 C 26 -24, 34 -12, 30 0 
                 C 22 8, -22 8, -30 0 Z"
              fill="${fill}"
              opacity="0.95"
            />
            <!-- Top Foliage Highlights -->
            <ellipse cx="-10" cy="-14" rx="9" ry="5" fill="#fff" opacity="0.15"/>
            <ellipse cx="6" cy="-15" rx="11" ry="6" fill="#fff" opacity="0.18"/>
            <ellipse cx="18" cy="-10" rx="8" ry="4" fill="#fff" opacity="0.12"/>
          </g>
        </g>
      `;
    };

    /**
     * Delicate Bonsai Blossom
     */
    const bonsaiBlossom = (cx, cy, r, delay = "0s") => {
      const petals = [0, 72, 144, 216, 288]
        .map(
          (angle) => `
            <ellipse
              cx="0"
              cy="${-r * 0.7}"
              rx="${r * 0.45}"
              ry="${r * 0.65}"
              fill="url(#${blossomGradId})"
              transform="rotate(${angle})"
              opacity="0.95"
            />
          `
        )
        .join("");
      return `
        <g transform="translate(${cx} ${cy})">
          <g class="flower-pop" style="animation-delay:${delay};">
            ${petals}
            <circle r="${Math.max(1.2, r * 0.3)}" fill="${amber}" />
          </g>
        </g>
      `;
    };

    const spark = (x, y, r, delay = "0s") => `
      <circle class="particle" cx="${x}" cy="${y}" r="${r}" fill="${amber}" opacity="0.75" style="animation-delay:${delay};"/>
    `;

    const defs = `
      <defs>
        <!-- Japanese Ceramic Pot Gradient -->
        <linearGradient id="${potGradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#3a3d40"/>
          <stop offset="40%" stop-color="#242628"/>
          <stop offset="100%" stop-color="#141517"/>
        </linearGradient>

        <!-- Trunk Bark Gradient -->
        <linearGradient id="${barkGradId}" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#5c3a21"/>
          <stop offset="50%" stop-color="#3d2413"/>
          <stop offset="100%" stop-color="#241307"/>
        </linearGradient>

        <!-- Soil / Moss Cushion Gradient -->
        <radialGradient id="${soilGradId}" cx="50%" cy="30%" r="75%">
          <stop offset="0%" stop-color="${dmoss}"/>
          <stop offset="60%" stop-color="#223018"/>
          <stop offset="100%" stop-color="#12180d"/>
        </radialGradient>

        <!-- Foliage Gradients -->
        <linearGradient id="${leafGradId}" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stop-color="${dmoss}"/>
          <stop offset="100%" stop-color="${moss}"/>
        </linearGradient>
        <linearGradient id="${leafGradLightId}" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stop-color="color-mix(in srgb, ${dmoss} 60%, ${moss})"/>
          <stop offset="100%" stop-color="color-mix(in srgb, ${moss} 80%, white)"/>
        </linearGradient>

        <!-- Blossom Pink-White Gradient -->
        <radialGradient id="${blossomGradId}" cx="50%" cy="30%" r="80%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="70%" stop-color="#fbcfe8"/>
          <stop offset="100%" stop-color="#f472b6"/>
        </radialGradient>

        <filter id="${softGlowId}" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="1.2" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
      </defs>
    `;

    // Minimalist Oval Japanese Pot with Feet & Moss Soil
    const pot = `
      <!-- Base Drop Shadow -->
      <ellipse cx="110" cy="154" rx="50" ry="6" fill="black" opacity="0.22"/>

      <!-- Pot Feet -->
      <rect x="68" y="140" width="8" height="6" rx="1.5" fill="#18191b"/>
      <rect x="144" y="140" width="8" height="6" rx="1.5" fill="#18191b"/>

      <!-- Main Shallow Oval Pot -->
      <path d="M 54 118 L 60 140 Q 110 148 160 140 L 166 118 Z" fill="url(#${potGradId})"/>
      
      <!-- Highlight Rim -->
      <ellipse cx="110" cy="118" rx="56" ry="9" fill="url(#${potGradId})"/>
      <ellipse cx="110" cy="118" rx="56" ry="9" stroke="rgba(255,255,255,0.15)" stroke-width="0.8" fill="none"/>

      <!-- Soil & Moss Surface Bed -->
      <ellipse cx="110" cy="116" rx="48" ry="7" fill="url(#${soilGradId})"/>
      <ellipse cx="85" cy="116" rx="8" ry="2.5" fill="${moss}" opacity="0.3"/>
      <ellipse cx="132" cy="117" rx="10" ry="3" fill="${moss}" opacity="0.25"/>
    `;

    let plantInner = "";

    if (stage === 0) {
      plantInner = `
        <g class="plant-sway">
          <ellipse cx="110" cy="114" rx="4" ry="2.5" fill="color-mix(in srgb, ${clay} 70%, black)" opacity="0.85"/>
          <path d="M110 114 C 109 108, 110 102, 111 96" stroke="${moss}" stroke-width="1.8" fill="none" stroke-linecap="round"/>
        </g>
      `;
    } else if (stage === 1) {
      plantInner = `
        <g class="plant-sway">
          <path d="M110 116 C 106 102, 114 92, 110 80" stroke="url(#${barkGradId})" stroke-width="2.6" fill="none" stroke-linecap="round"/>
          ${bonsaiCloud(106, 80, 0.45, -12, "0s", "light")}
          ${bonsaiCloud(114, 78, 0.38, 15, "0.08s", "light")}
        </g>
      `;
    } else if (stage === 2) {
      plantInner = `
        <g class="plant-sway">
          <path d="M110 116 C 102 102, 118 90, 108 70" stroke="url(#${barkGradId})" stroke-width="3.2" fill="none" stroke-linecap="round"/>
          ${bonsaiCloud(102, 82, 0.55, -18, "0s")}
          ${bonsaiCloud(118, 74, 0.48, 20, "0.08s")}
          ${bonsaiCloud(108, 68, 0.42, -5, "0.14s", "light")}
        </g>
      `;
    } else if (stage === 3) {
      plantInner = `
        <g class="plant-sway">
          <path d="M110 116 C 98 100, 122 84, 106 54" stroke="url(#${barkGradId})" stroke-width="4" fill="none" stroke-linecap="round"/>
          ${bonsaiCloud(96, 85, 0.65, -22, "0s")}
          ${bonsaiCloud(122, 75, 0.6, 22, "0.08s")}
          ${bonsaiCloud(98, 62, 0.52, -12, "0.12s")}
          ${bonsaiCloud(108, 52, 0.5, 5, "0.18s")}
        </g>
      `;
    } else if (stage === 4) {
      plantInner = `
        <g class="plant-sway">
          <!-- Curving Trunk -->
          <path d="M110 116 C 92 98, 126 78, 98 44" stroke="url(#${barkGradId})" stroke-width="4.8" fill="none" stroke-linecap="round"/>
          <path d="M108 72 C 124 64, 134 58, 138 52" stroke="url(#${barkGradId})" stroke-width="2.4" fill="none" stroke-linecap="round"/>
          ${bonsaiCloud(90, 84, 0.75, -25, "0s")}
          ${bonsaiCloud(138, 52, 0.65, 20, "0.08s")}
          ${bonsaiCloud(92, 60, 0.6, -15, "0.12s")}
          ${bonsaiCloud(98, 42, 0.58, -8, "0.22s")}
          ${bonsaiCloud(112, 40, 0.52, 10, "0.28s")}
        </g>
      `;
    } else if (stage === 5) {
      plantInner = `
        <g class="plant-sway">
          <path d="M110 116 C 88 96, 128 72, 94 36" stroke="url(#${barkGradId})" stroke-width="5.5" fill="none" stroke-linecap="round"/>
          <path d="M104 68 Q 128 58, 142 48" stroke="url(#${barkGradId})" stroke-width="2.8" fill="none" stroke-linecap="round"/>
          <path d="M96 50 Q 80 44, 72 38" stroke="url(#${barkGradId})" stroke-width="2" fill="none" stroke-linecap="round"/>
          ${bonsaiCloud(84, 82, 0.82, -26, "0s")}
          ${bonsaiCloud(142, 48, 0.72, 22, "0.1s")}
          ${bonsaiCloud(72, 38, 0.6, -20, "0.15s")}
          ${bonsaiCloud(92, 34, 0.68, -10, "0.22s")}
          ${bonsaiCloud(110, 32, 0.62, 12, "0.28s")}
          ${bonsaiBlossom(82, 34, 4.2, "0.08s")}
          ${bonsaiBlossom(104, 28, 4.8, "0.16s")}
          ${bonsaiBlossom(136, 44, 4.2, "0.24s")}
        </g>
      `;
    } else if (stage === 6) {
      plantInner = `
        <g class="plant-sway">
          <path d="M110 116 C 84 94, 130 68, 90 28" stroke="url(#${barkGradId})" stroke-width="6" fill="none" stroke-linecap="round"/>
          <path d="M102 66 Q 132 54, 148 44" stroke="url(#${barkGradId})" stroke-width="3.2" fill="none" stroke-linecap="round"/>
          <path d="M94 44 Q 74 38, 62 30" stroke="url(#${barkGradId})" stroke-width="2.4" fill="none" stroke-linecap="round"/>
          ${bonsaiCloud(80, 80, 0.9, -28, "0s")}
          ${bonsaiCloud(148, 44, 0.8, 24, "0.08s")}
          ${bonsaiCloud(62, 30, 0.68, -22, "0.12s")}
          ${bonsaiCloud(88, 26, 0.78, -12, "0.22s")}
          ${bonsaiCloud(112, 24, 0.7, 14, "0.26s")}
          ${bonsaiBlossom(62, 26, 4.8, "0.1s")}
          ${bonsaiBlossom(88, 20, 5.5, "0.18s")}
          ${bonsaiBlossom(114, 18, 5.0, "0.22s")}
          ${bonsaiBlossom(142, 40, 4.8, "0.28s")}
        </g>
      `;
    } else {
      plantInner = `
        <g class="plant-sway" filter="url(#${softGlowId})">
          <path d="M110 116 C 80 92, 132 64, 86 20" stroke="url(#${barkGradId})" stroke-width="6.5" fill="none" stroke-linecap="round"/>
          <path d="M100 64 Q 134 50, 154 38" stroke="url(#${barkGradId})" stroke-width="3.5" fill="none" stroke-linecap="round"/>
          <path d="M92 40 Q 70 34, 56 24" stroke="url(#${barkGradId})" stroke-width="2.6" fill="none" stroke-linecap="round"/>
          ${bonsaiCloud(76, 78, 1.0, -30, "0s")}
          ${bonsaiCloud(154, 38, 0.88, 26, "0.08s")}
          ${bonsaiCloud(56, 24, 0.75, -24, "0.12s")}
          ${bonsaiCloud(84, 18, 0.88, -14, "0.22s")}
          ${bonsaiCloud(114, 16, 0.8, 16, "0.28s")}
          ${bonsaiBlossom(54, 20, 5.2, "0.12s")}
          ${bonsaiBlossom(76, 14, 5.8, "0.2s")}
          ${bonsaiBlossom(108, 10, 6.4, "0.28s")}
          ${bonsaiBlossom(132, 22, 5.5, "0.16s")}
          ${bonsaiBlossom(152, 34, 5.2, "0.24s")}
          ${spark(78, 10, 1.6, "0.4s")}
          ${spark(124, 6, 1.5, "0.8s")}
          ${spark(102, 4, 1.4, "1.1s")}
          ${spark(146, 14, 1.5, "0.6s")}
        </g>
      `;
    }

    container.innerHTML = `
      <svg viewBox="0 0 220 170" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        ${defs}
        ${pot}
        ${plantInner}
      </svg>
    `;

    if (labelEl) labelEl.textContent = nameLabels[stage];

    if (subEl) {
      let nextText = null;
      if (typeof getNextPlantStage === "function") {
        const next = getNextPlantStage(total);
        if (next) {
          nextText = `${next.remaining} session${next.remaining === 1 ? "" : "s"} to ${next.label.toLowerCase()}`;
        }
      }

      if (stage >= nameLabels.length - 1) {
        subEl.textContent = `Flourishing · ${total} session${total === 1 ? "" : "s"} grown`;
      } else if (nextText) {
        subEl.textContent = nextText;
      } else {
        subEl.textContent = `${total} session${total === 1 ? "" : "s"} grown`;
      }
    }
  }

  window.Plant = {
    renderPlant,
    getStageIndex,
  };
})();