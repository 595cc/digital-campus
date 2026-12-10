import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CAMERA, COLORS } from './Config.js';
import { Orbit } from '../controls/Orbit.js';
import { Campus } from '../campus/Campus.js';
import { Landscape } from '../campus/Landscape.js';
import { Labels } from '../campus/Labels.js';
import { Gate } from '../campus/Gate.js';
import { buildTerrain, isTerrainEnabled, isCampusSlope } from '../campus/Terrain.js';
import { mergeStatic } from '../campus/mergeStatic.js';

const KIND_LABELS = {
  dormitory: '宿舍',
  university: '教学 / 公共建筑',
  custom: '服务 / 配套',
};

// 场景骨架：渲染器 + 相机 + 基础光 + 地面 + 校园白模
export class App {
  constructor(canvas) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    // 触屏设备像素密度高，1.5 倍已足够清晰，可显著降低填充率压力
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, coarsePointer ? 1.5 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.72;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // 场景与光照都是静态的：阴影贴图只在首帧生成一次，省掉每帧整套阴影 draw call
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(COLORS.background);
    // 大气雾：颜色与背景一致，让远处地形融进天空；near 每帧按相机到校区的距离重算，校园本身不受影响
    this.scene.fog = new THREE.Fog(COLORS.background, 2000, 4600);

    // 程序化环境贴图，为后续 PBR 材质提供柔和反射
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.25;
    pmrem.dispose();

    this.campus = new Campus(this.scene);
    this.landscape = new Landscape(this.scene);
    this.labels = new Labels(this.scene, this.campus);
    this.gate = new Gate(this.scene, { x: 42, z: -482 });
    this.addGround();
    this.addLights(this.campus.bounds.center);

    // 所有静态内容建完后统一合批：draw call 由网格数降到渲染状态数
    // ?nomerge=1 保留逐栋网格，供定位「某个顶点属于哪栋楼」这类核对用
    const mergeStart = performance.now();
    this.batches = new URLSearchParams(window.location.search).has('nomerge')
      ? []
      : mergeStatic(this.scene);
    this.mergeMs = Math.round(performance.now() - mergeStart);

    this.camera = new THREE.PerspectiveCamera(
      CAMERA.fov,
      window.innerWidth / window.innerHeight,
      CAMERA.near,
      CAMERA.far
    );

    this.orbit = new Orbit(this.camera, this.canvas, this.campus.bounds);
    this.applyCameraParam();

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDown = null;
    this.bindPicking();
    this.bindLabelToggle();
    this.bindTerrainStatus();

    window.addEventListener('resize', () => this.resize());
  }

  // 点击拾取建筑：按下与抬起位移小于 5px 才算点击，避免拖拽视角时误弹卡片
  bindPicking() {
    const canvas = this.renderer.domElement;

    canvas.addEventListener('pointerdown', (e) => {
      this.pointerDown = { x: e.clientX, y: e.clientY };
    });

    canvas.addEventListener('pointerup', (e) => {
      const start = this.pointerDown;
      this.pointerDown = null;
      if (!start) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) return;
      const building = this.pick(e);
      if (building) this.showInfoCard(building);
      else this.hideInfoCard();
    });

    canvas.addEventListener('pointermove', (e) => {
      if (e.buttons !== 0) return;
      canvas.style.cursor = this.pick(e) ? 'pointer' : 'default';
    });

    document.getElementById('info-close').addEventListener('click', () => this.hideInfoCard());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.hideInfoCard();
    });
  }

  // 楼名显示开关
  bindLabelToggle() {
    const button = document.getElementById('label-toggle');
    button.addEventListener('click', () => {
      const next = !button.classList.contains('on');
      button.classList.toggle('on', next);
      this.labels.setVisible(next);
    });
  }

  // 右上角显示当前地形模式，方便确认预览开关是否生效
  bindTerrainStatus() {
    const el = document.getElementById('terrain-status');
    if (!el) return;
    if (!isTerrainEnabled()) el.textContent = '地形：关闭（平地）';
    else if (isCampusSlope()) el.textContent = '地形：校外起伏 + 校内平面坡面 + 两处绿山';
    else el.textContent = '地形：校外起伏 · 校内平整';
  }

  // ?cam=px,py,pz,tx,ty,tz 指定初始机位（可分享的视角链接）
  applyCameraParam() {
    const cam = new URLSearchParams(window.location.search).get('cam');
    if (!cam) return;
    const v = cam.split(',').map(Number);
    if (v.length === 6 && v.every(Number.isFinite)) this.orbit.setCamera(...v);
  }

  pick(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.campus.pickProxies, false);
    for (const hit of hits) {
      if (hit.object.userData && hit.object.userData.id) return hit.object.userData;
    }
    return null;
  }

  showInfoCard(building) {
    document.getElementById('info-name').textContent = building.name || '未命名';
    document.getElementById('info-kind').textContent = KIND_LABELS[building.kind] || '其他';
    document.getElementById('info-floors').textContent = `${building.floors} 层`;
    document.getElementById('info-height').textContent = `${building.height} m`;
    document.getElementById('info-id').textContent = building.id;
    document.getElementById('info-card').classList.remove('hidden');
  }

  hideInfoCard() {
    document.getElementById('info-card').classList.add('hidden');
  }

  addLights(target) {
    const hemisphere = new THREE.HemisphereLight(0xffffff, 0x8a9088, 0.2);
    this.scene.add(hemisphere);

    this.sun = new THREE.DirectionalLight(0xffffff, 2.4);
    this.sun.position.set(target.x - 450, 400, target.z - 350);
    this.sun.target.position.copy(target);
    this.scene.add(this.sun.target);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const half = 900;
    this.sun.shadow.camera.left = -half;
    this.sun.shadow.camera.right = half;
    this.sun.shadow.camera.top = half;
    this.sun.shadow.camera.bottom = -half;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 2500;
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun);
  }

  // 地面：地形网格（未启用地形时就是一块 4km 的平地，校内压低 0.6m 让位给校园地面）
  addGround() {
    const mesh = buildTerrain({ color: COLORS.ground });
    this.scene.add(mesh);
  }

  start() {
    this.renderer.setAnimationLoop(() => {
      this.orbit.update();
      this.labels.update(this.camera);
      this.updateFog();
      this.renderer.render(this.scene, this.camera);
    });
  }

  // 雾的起点跟着相机走：相机离校区越远，雾越晚开始，保证校园永远在雾外
  updateFog() {
    const fog = this.scene.fog;
    if (!fog) return;
    const distance = this.camera.position.distanceTo(this.campus.bounds.center);
    fog.near = Math.max(1300, distance + 700);
    fog.far = fog.near + 2600;
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }
}
