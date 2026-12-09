import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CAMERA } from '../core/Config.js';

// 轨道相机：环绕、缩放、平移
export class Orbit {
  constructor(camera, domElement, view) {
    this.camera = camera;
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = CAMERA.minDistance;
    this.controls.maxDistance = CAMERA.maxDistance;
    this.controls.maxPolarAngle = CAMERA.maxPolarAngle;

    if (view) this.setView(view.center, view.distance);
  }

  // 围绕目标点设置俯视机位
  setView(target, distance) {
    const direction = new THREE.Vector3(0, 1.05, 1).normalize();
    this.controls.target.copy(target);
    this.camera.position.copy(target).addScaledVector(direction, distance);
    this.controls.update();
  }

  update() {
    this.controls.update();
  }

  // 直接指定机位与目标点（?cam=px,py,pz,tx,ty,tz）
  setCamera(px, py, pz, tx, ty, tz) {
    this.camera.position.set(px, py, pz);
    this.controls.target.set(tx, ty, tz);
    this.controls.update();
  }
}
