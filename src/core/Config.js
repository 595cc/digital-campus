// 全局常量
// 坐标约定：1 单位 = 1 米，+X 向东，+Z 向南，Y 轴朝上
export const COLORS = {
  background: 0xd7dee4,
  ground: 0xb2bab5,
  campusGround: 0xbdc5be,
  boundary: 0x5f6d7a,
  // 道路：卫星影像取样为浅灰混凝土，略偏中性灰
  roads: 0x85898a,
  // 水体：卫星实测为深绿灰（水面覆盖浮萍），此前偏蓝
  water: 0x4c5b53,
  // 缓冲带：跑道外沿深蓝灰边带
  trackApron: 0x475a64,
  // 跑道面层：卫星取样约 #8A5A51，砖红橡胶
  trackSurface: 0x8a5a4e,
  // 内场：卫星影像为深色人工草坪（约 #47504B），此前偏亮偏绿
  trackInfield: 0x4d5b4a,
  trees: [0x4e7a4a, 0x5d8a52, 0x6b9459],
  // 两处绿山的林下地面（卫星影像里林地比裸地暗、偏绿），只在 ?terrain=campus 生效
  hillGrass: 0x7f9a72,
  // 草坪/林下地面（卫星植被掩膜矢量化，tools/build-green.py → _ref/green-v2.json），两种模式都生效
  lawn: 0x93b07d,
  // 立面墙色：当前为白模阶段，统一用浅灰便于核对体量
  // （实景色为红砖 + 白窗带，待逐栋建筑档案完成后按楼恢复）
  buildings: {
    dormitory: 0xd6d5d1,
    university: 0xdfdfdb,
    custom: 0xcfccc5,
  },
};

export const CAMERA = {
  fov: 45,
  near: 5,
  far: 5000,
  minDistance: 40,
  maxDistance: 2400,
  maxPolarAngle: Math.PI * 0.49,
};
