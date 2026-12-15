// ponytail: пока только ru; словарь en и переключение языка — этап 6
const ru = {
  tabLists: 'Списки',
  tabCatalog: 'Каталог',
  tabFriends: 'Друзья',
  soon: 'Скоро здесь что-то появится',
  openInTelegram: 'Откройте Распробуй из Telegram',
  mine: 'Мои',
  shared: 'Общие со мной',
  newList: '+ Список',
  noLists: 'Пока нет списков. Создайте первый: например, «Торты» или «Кофейни».',
  noAccess: 'Нет доступа к этому списку',
  notFound: 'Список удалён или не найден',
  error: 'Что-то пошло не так',
  public: 'Открытый',
  private: 'Закрытый',
  publicHint: 'Виден всем, любой может голосовать',
  privateHint: 'Только вы и приглашённые друзья',
  title: 'Название',
  description: 'Описание',
  note: 'Заметка',
  category: 'Категория',
  emoji: 'Эмодзи',
  save: 'Сохранить',
  delete: 'Удалить',
  edit: 'Изменить',
  newListTitle: 'Новый список',
  editListTitle: 'Настройки списка',
  newCategoryTitle: 'Новая категория',
  editCategoryTitle: 'Категория',
  newItemTitle: 'Новый вариант',
  editItemTitle: 'Вариант',
  addCategory: '+ Категория',
  addItem: '+ Вариант',
  moveUp: '↑ Выше',
  moveDown: '↓ Ниже',
  noCategories: 'Добавьте первую категорию, например «Торт», а в неё — варианты.',
  noItems: 'Пока пусто',
  nothingFound: 'Ничего не найдено',
  search: 'Поиск',
  filterAll: 'Все',
  filterFav: 'Любимое',
  filterBad: 'Не понравилось',
  filterUnrated: 'Без моей оценки',
  sortOwn: 'Свой порядок',
  sortMine: 'По моей оценке',
  sortAvg: 'По средней',
  sortNew: 'Новые',
  author: 'Автор',
  others: 'Остальные',
  yours: 'Ваша',
  average: 'Среднее',
  confirmDeleteList: 'Удалить список со всеми категориями, вариантами и оценками?',
  confirmDeleteCategory: 'Удалить категорию вместе со всеми её вариантами?',
  confirmDeleteItem: 'Удалить вариант?',
  confirmToPublic: 'Сделать список открытым? Его увидят все, оценки участников станут анонимными голосами, а участники потеряют право редактировать.',
  confirmToPrivate: 'Сделать список закрытым? Голоса всех, кроме вас и участников, будут удалены.',
  by: 'автор',
}

export const t = ru

export function plural(n: number, [one, few, many]: [string, string, string]) {
  const m10 = n % 10, m100 = n % 100
  const w = m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many
  return `${n} ${w}`
}

export const itemsCount = (n: number) => plural(n, ['вариант', 'варианта', 'вариантов'])
