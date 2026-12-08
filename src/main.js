import '../styles/base.css';
import { App } from './core/App.js';

const app = new App(document.getElementById('scene'));
app.start();

// 调试用：控制台可直接访问场景，便于定点截图核对
window.__app = app;
