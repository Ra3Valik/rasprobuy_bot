import type { Category, Item, ListMeta, Me } from './api.ts'

export type Screen =
  | { name: 'home' }
  | { name: 'list'; pid: string }
  | { name: 'listForm'; list?: ListMeta }
  | { name: 'categoryForm'; pid: string; categories: Category[]; category?: Category }
  | { name: 'itemForm'; categories: Category[]; categoryId: number; item?: Item }
  | { name: 'members'; pid: string }

export type Nav = {
  push: (s: Screen) => void
  replace: (s: Screen) => void
  back: (n?: number) => void
}

// v растёт, когда экран снова становится верхним: повод перезагрузить данные
export type ScreenProps = { nav: Nav; v: number; me: Me }
