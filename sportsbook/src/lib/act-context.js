// הקשר הבקשה בכניסה לחשבון מתוך הניהול: { real, acting, impId } — נקרא על ידי יומן הביקורת וקבלת טפסים
import { AsyncLocalStorage } from 'node:async_hooks';
export const actCtx = new AsyncLocalStorage();
