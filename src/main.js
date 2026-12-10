import '../styles/base.css';
import { App } from './core/App.js';
import { heightAt } from './campus/Terrain.js';

const app = new App(document.getElementById('scene'));
app.start();

// 调试用：控制台可直接访问场景与地形高度，便于定点截图、核对模型是否贴地
window.__app = app;
window.__heightAt = heightAt;
