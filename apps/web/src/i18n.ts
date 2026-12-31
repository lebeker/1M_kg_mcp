const en = {
  widgets: 'Compatible widgets', noWidgets: 'No widgets match this selection.', display: 'Use these arguments with displayWidget in MCP.',
  language: 'Language', home: 'Knowledge graph', workspace: 'Local workspace',
  results: 'Search results', empty: 'No matches. Try another topic or broaden the filters.',
  unavailable: 'This record is unavailable.', changed: 'The graph changed. Reload to try again.',
  failed: 'Unable to load data. Check the request and graph service.', retry: 'Retry', loading: 'Loading…',
  graph: 'Graph', node: 'Node', fragment: 'Fragment', score: 'Semantic similarity', relation: 'Relationship',
  previous: 'Previous', next: 'Next', explore: 'Explore your graphs', query: 'Question or topic',
  placeholder: 'What are you looking for?', all: 'All graphs', show: 'Show', everything: 'Everything',
  graphs: 'Graphs', fragments: 'Fragments', nodes: 'Nodes', kind: 'Node kind', any: 'Any kind',
  search: 'Search', yours: 'Your graphs', none: 'No accessible graphs yet. Create or import a graph through MCP to start exploring.',
  moved: 'This fragment has changed.', matched: 'Matched relationship', here: 'This node',
  loadingEdges: 'Loading relationships…', more: 'Load more', noEdges: 'No relationships.',
  edges: 'Relationships', one: 'one hop', two: 'two hops', expand: 'Expand to two hops', collapse: 'Show one hop',
  within: 'Search this graph', back: 'Back to results', backGraphs: 'Back to graphs',
  in: 'toward target', out: 'toward source', both: 'both directions', undirected: 'undirected',
};
const uk: typeof en = {
  widgets: 'Сумісні віджети', noWidgets: 'Немає віджетів для вибраних даних.', display: 'Передайте ці аргументи до displayWidget у MCP.',
  language: 'Мова', home: 'Граф знань', workspace: 'Локальний простір',
  results: 'Результати пошуку', empty: 'Збігів немає. Спробуйте іншу тему або розширте фільтри.',
  unavailable: 'Цей запис недоступний.', changed: 'Граф змінився. Оновіть сторінку.',
  failed: 'Не вдалося завантажити дані. Перевірте запит і сервіс графів.', retry: 'Повторити', loading: 'Завантаження…',
  graph: 'Граф', node: 'Вузол', fragment: 'Фрагмент', score: 'Семантична подібність', relation: 'Зв’язок',
  previous: 'Назад', next: 'Далі', explore: 'Досліджуйте свої графи', query: 'Запитання або тема',
  placeholder: 'Що ви шукаєте?', all: 'Усі графи', show: 'Показати', everything: 'Усе',
  graphs: 'Графи', fragments: 'Фрагменти', nodes: 'Вузли', kind: 'Тип вузла', any: 'Будь-який тип',
  search: 'Шукати', yours: 'Ваші графи', none: 'Немає доступних графів. Створіть або імпортуйте граф через MCP.',
  moved: 'Цей фрагмент змінився.', matched: 'Знайдений зв’язок', here: 'Цей вузол',
  loadingEdges: 'Завантаження зв’язків…', more: 'Завантажити ще', noEdges: 'Зв’язків немає.',
  edges: 'Зв’язки', one: 'один крок', two: 'два кроки', expand: 'Розгорнути на два кроки', collapse: 'Показати один крок',
  within: 'Шукати в цьому графі', back: 'До результатів', backGraphs: 'До графів',
  in: 'до цілі', out: 'до джерела', both: 'в обох напрямках', undirected: 'без напрямку',
};
const ru: typeof en = {
  widgets: 'Совместимые виджеты', noWidgets: 'Нет виджетов для выбранных данных.', display: 'Передайте эти аргументы в displayWidget в MCP.',
  language: 'Язык', home: 'Граф знаний', workspace: 'Локальное пространство',
  results: 'Результаты поиска', empty: 'Совпадений нет. Попробуйте другую тему или расширьте фильтры.',
  unavailable: 'Эта запись недоступна.', changed: 'Граф изменился. Обновите страницу.',
  failed: 'Не удалось загрузить данные. Проверьте запрос и сервис графов.', retry: 'Повторить', loading: 'Загрузка…',
  graph: 'Граф', node: 'Узел', fragment: 'Фрагмент', score: 'Семантическое сходство', relation: 'Связь',
  previous: 'Назад', next: 'Далее', explore: 'Исследуйте свои графы', query: 'Вопрос или тема',
  placeholder: 'Что вы ищете?', all: 'Все графы', show: 'Показать', everything: 'Всё',
  graphs: 'Графы', fragments: 'Фрагменты', nodes: 'Узлы', kind: 'Тип узла', any: 'Любой тип',
  search: 'Искать', yours: 'Ваши графы', none: 'Нет доступных графов. Создайте или импортируйте граф через MCP.',
  moved: 'Этот фрагмент изменился.', matched: 'Найденная связь', here: 'Этот узел',
  loadingEdges: 'Загрузка связей…', more: 'Загрузить ещё', noEdges: 'Нет связей.',
  edges: 'Связи', one: 'один шаг', two: 'два шага', expand: 'Развернуть на два шага', collapse: 'Показать один шаг',
  within: 'Искать в этом графе', back: 'К результатам', backGraphs: 'К графам',
  in: 'к цели', out: 'к источнику', both: 'в обоих направлениях', undirected: 'без направления',
};

const messages = { en, uk, ru };
export const languages = { en: 'English', uk: 'Українська', ru: 'Русский' };
const preferred = [localStorage.getItem('locale'), ...navigator.languages].map(v => v?.split('-')[0]);
export const locale = preferred.find((v): v is keyof typeof messages => !!v && Object.hasOwn(messages, v)) ?? 'en';
export const t = messages[locale];
document.documentElement.lang = locale;
document.title = t.home;
