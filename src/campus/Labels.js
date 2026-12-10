import * as THREE from 'three';
import data from '../../_ref/buildings-v2.json';
import { heightAt } from './Terrain.js';

// 楼名标签：Sprite 始终面向相机，屏幕尺寸固定，按相机距离淡出
export class Labels {
  constructor(scene, campus) {
    this.group = new THREE.Group();
    scene.add(this.group);

    // 标签要立在楼顶上方：基准用楼板实际抬到的高度（坡面模式下比中心地形高），
    // 没有抬升记录时退回中心地形高度。
    const baseOf = (building) => {
      const info = campus && campus.lifts && campus.lifts.get(building.id);
      return info ? info.lift : heightAt(building.x, building.z);
    };

    this.items = [];
    for (const building of data.buildings) {
      if (!building.name) continue;
      const sprite = makeLabelSprite(building.name);
      sprite.position.set(
        building.x,
        (building.height || 15) + 10 + baseOf(building),
        building.z
      );
      this.group.add(sprite);
      this.items.push(sprite);
    }

    this._dir = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this.visible = true;
  }

  // 楼名显示开关
  setVisible(visible) {
    this.visible = visible;
    this.group.visible = visible;
  }

  // 远处淡出；屏幕上重叠的标签只保留离相机最近的一个，避免同名楼挤成一团
  update(camera) {
    if (!this.visible) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const p00 = camera.projectionMatrix.elements[0];
    const p11 = camera.projectionMatrix.elements[5];
    const forward = camera.getWorldDirection(this._dir);

    const ordered = this.items
      .map((sprite) => ({ sprite, distance: camera.position.distanceTo(sprite.position) }))
      .sort((a, b) => a.distance - b.distance);

    const kept = [];
    for (const { sprite, distance } of ordered) {
      const fade = THREE.MathUtils.clamp((2200 - distance) / 600, 0, 1);
      if (fade <= 0.01) {
        sprite.visible = false;
        continue;
      }

      const toSprite = this._v.copy(sprite.position).sub(camera.position);
      if (toSprite.dot(forward) <= 0) {
        sprite.visible = false;
        continue;
      }

      const ndc = this._v.copy(sprite.position).project(camera);
      const w = sprite.scale.x * p00 * width * 0.5;
      const h = sprite.scale.y * p11 * height * 0.5;
      const x = (ndc.x * 0.5 + 0.5) * width;
      const y = (-ndc.y * 0.5 + 0.5) * height;
      const rect = { x: x - w * 0.5, y: y - h * 0.5, w, h };

      if (kept.some((r) => overlaps(r, rect))) {
        sprite.visible = false;
        continue;
      }
      kept.push(rect);
      sprite.visible = true;
      sprite.material.opacity = fade;
    }
  }
}

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// 用 Canvas 画一个圆角深色底 + 白字的标签贴图
function makeLabelSprite(text) {
  const font = '600 44px "Microsoft YaHei", system-ui, sans-serif';
  const padX = 22;
  const height = 72;

  const measure = document.createElement('canvas').getContext('2d');
  measure.font = font;
  const width = Math.ceil(measure.measureText(text).width) + padX * 2;

  const dpr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const radius = height / 2;
  ctx.beginPath();
  ctx.roundRect(1, 1, width - 2, height - 2, radius);
  ctx.fillStyle = 'rgba(14, 20, 26, 0.7)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#eef3f7';
  ctx.fillText(text, width / 2, height / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    sizeAttenuation: false,
  });

  const sprite = new THREE.Sprite(material);
  // sizeAttenuation=false 时 scale 以视口高度为单位，保持屏幕尺寸恒定
  const labelHeight = 0.032;
  sprite.scale.set(labelHeight * (width / height), labelHeight, 1);
  sprite.renderOrder = 10;
  return sprite;
}
