import * as v from 'valibot'
import { LIMITS } from './limits.ts'

const title = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(LIMITS.title))
const text = (max: number) => v.nullish(v.pipe(v.string(), v.trim(), v.maxLength(max)))
const visibility = v.picklist(['public', 'private'])
const emoji = v.nullish(v.pipe(v.string(), v.trim(), v.maxLength(16)))

export const List = v.object({
  title,
  description: text(LIMITS.listDescription),
  visibility: v.optional(visibility, 'private'),
})
export const ListPatch = v.object({
  title: v.optional(title),
  description: text(LIMITS.listDescription),
  visibility: v.optional(visibility),
  confirm: v.optional(v.boolean()),
})

export const Category = v.object({ title, emoji })
export const CategoryPatch = v.object({
  title: v.optional(title),
  emoji,
  position: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(1000))),
})

export const Item = v.object({ title, note: text(LIMITS.itemNote) })
export const ItemPatch = v.object({
  title: v.optional(title),
  note: text(LIMITS.itemNote),
  category_id: v.optional(v.pipe(v.number(), v.integer())),
})

export const Rating = v.object({ score: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10)) })

export const Comment = v.object({ text: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(LIMITS.comment)) })

export const Member = v.object({ userId: v.pipe(v.number(), v.integer()) })

export const Report = v.object({ reason: v.nullish(v.pipe(v.string(), v.trim(), v.maxLength(200))) })
// картинки из поиска Wikimedia Commons; другие адреса не принимаем
export const ImageUrl = v.object({
  url: v.pipe(v.string(), v.maxLength(1000), v.regex(/^https:\/\/(upload|thumb)\.wikimedia\.org\//)),
})
export const Me = v.object({ lang: v.picklist(['ru', 'en']) })
