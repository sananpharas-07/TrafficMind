import * as THREE from 'three';

function applyTextureDefaults(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createAsphaltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Base dark asphalt
  ctx.fillStyle = '#141a28';
  ctx.fillRect(0, 0, size, size);

  // Subtle aggregate grain
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 18 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${v},${v + 5},${v + 15})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Faint tire tracks
  ctx.fillStyle = 'rgba(8, 12, 22, 0.25)';
  ctx.fillRect(size * 0.2, 0, size * 0.14, size);
  ctx.fillRect(size * 0.66, 0, size * 0.14, size);

  return applyTextureDefaults(canvas, maxAnisotropy, true, 1, 8);
}

export function createBuildingFacadeTexture(
  maxAnisotropy: number,
  seedOffset = 0
): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Deep navy slate glass body
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#162440');
  grad.addColorStop(1, '#091122');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal structural mullions
  ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
  for (let y = 0; y < h; y += 24) {
    ctx.fillRect(0, y, w, 2);
  }

  // Window lights with deterministic pseudo-random distribution
  const cols = 8;
  const rows = 20;
  const padX = 6;
  const padY = 6;
  const cellW = w / cols;
  const cellH = h / rows;

  let seed = 1337 + seedOffset * 97;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let r = 1; r < rows - 1; r++) {
    for (let c = 0; c < cols; c++) {
      const p = rand();
      if (p > 0.72) {
        const cyanTint = p > 0.89;
        ctx.fillStyle = cyanTint
          ? 'rgba(56, 189, 248, 0.55)'
          : 'rgba(219, 234, 254, 0.28)';
        ctx.fillRect(
          c * cellW + padX * 0.6,
          r * cellH + padY * 0.6,
          cellW - padX * 1.2,
          cellH - padY * 1.3
        );
      } else if (p > 0.48) {
        ctx.fillStyle = 'rgba(30, 58, 108, 0.42)';
        ctx.fillRect(
          c * cellW + padX * 0.6,
          r * cellH + padY * 0.6,
          cellW - padX * 1.2,
          cellH - padY * 1.3
        );
      }
    }
  }

  return applyTextureDefaults(canvas, maxAnisotropy, true, 1, 1);
}

export function createGridGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#070e20';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.04)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(size / 2, 0);
  ctx.lineTo(size / 2, size);
  ctx.moveTo(0, size / 2);
  ctx.lineTo(size, size / 2);
  ctx.stroke();

  return applyTextureDefaults(canvas, maxAnisotropy, true, 24, 24);
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.06,
    size / 2,
    size / 2,
    size * 0.48
  );
  grad.addColorStop(0, 'rgba(2, 6, 23, 0.72)');
  grad.addColorStop(0.6, 'rgba(2, 6, 23, 0.35)');
  grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
