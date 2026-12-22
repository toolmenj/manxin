import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles/base.css';
import './styles/prototype.css';
import './styles/app.css';
import './styles/era-map.css';
import './styles/paper-grid.css';
import './styles/skin-slow.css';

// 整站用「如今也慢」新美術（styles/skin-slow.css）；拿掉這一行，舊頁面就回到原本的樣子
document.documentElement.dataset.skin = 'slow';

createRoot(document.getElementById('root')!).render(<App />);
