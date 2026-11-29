// 授权状态的响应式视图（开源版空实现）。
//
// 开源版无 Pro 授权逻辑，isPro() 恒 false。本文件与私有版 pro-status.js 保持同一接口，
// 让共用组件（如 OfflineCores / 顶栏徽章）无需分版本判断。私有版替换为读 license 的实现。
import { ref } from 'vue'

export const proActive = ref(false)
export const proDays = ref(0)

export function refreshPro() { return false }
export function logoutPro() { /* 开源版无授权，空操作 */ }
