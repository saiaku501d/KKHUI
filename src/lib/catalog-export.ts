// The rows of the data export (/export/): every field of every game and developer, built at build time from the same
// helpers the pages use, so that a file says what the site says. Only public data: no hidden links, no addresses of
// F95zone threads, no pending suggestions, no war statuses of people. Formats and profiles: src/lib/export-format.ts.
import games from '../data/games.json';
import developers from '../data/developers.json';
import catalogDescriptions from '../data/game-descriptions.json';
import { activeLinks } from '../../scripts/link-status.mjs';
import { getGameTitles } from './game-titles';
import { getGameDisplayTags, getAvailableTagDefinitions } from './catalog-tags';
import { catalogWarnings } from './catalog-warnings';
import { getUkrainianLocalization, severityLabels } from './warning-scores';
import type { WarningRating } from './warning-scores';
import { ratingGroupOf, ratingGroups, ratingMinimum, ratingOfGame } from './game-ratings';
import { kuliPageOf } from './kuli';
import { gravkPageOf } from './gravk';
import { curatorName, curatorRatingLabels, curatorReviewOf } from './steam-curator';
import { materialsOf, resourcesOf } from './game-materials';
import { participation, rolesText } from './participation';
import { siteAvatarUrl, siteCoverCandidates } from './covers';
import type { Covers } from './covers';
import { dateKindLabels } from './game-dates';
import type { GameDates } from './game-dates';
import {
  adultContentLabels, adultUnconfirmedLabel, availabilityLabels, developerTypeLabels, regionalStatusLabels, releaseLabels,
} from './labels';
import { platformKey, platformName, sortLinks } from './platforms';
import { engineName } from '../../scripts/engines.mjs';
import type { ExportEntity, ExportField, ExportItem, ExportRow, FilterGroup } from './export-format';

type Link = { id: string; platform: string; label?: string; url: string; roles?: string[]; public?: boolean; inactive?: { since: string; note?: string } };
type Game = {
  id: string; slug: string; title: string; originalTitle: string; titleTranslation?: string; synonyms?: string[]; developerIds: string[];
  releaseStatus: string; engine?: string | null; engineVersion?: string; dates?: GameDates | null; covers?: Covers;
  adultContent?: { level: string; unconfirmed?: true }; trash?: true; localization: { uk?: string; ru?: string };
  regionalAvailability?: { linkId: string; regions: { ru: { access: string; purchase: string } } }[];
  steam?: { appId: number | string | null } | null; links: Link[];
  sourceDescriptions?: { linkId: string; language: string; text: string }[];
  createdAt?: string; updatedAt?: string;
};
type Developer = {
  id: string; slug: string; name: string; type: string; country: string; links: Link[];
  aliases: { name: string }[]; avatar?: string | null; createdAt?: string; updatedAt?: string;
};

const allGames = games as unknown as Game[];
const allDevelopers = developers as unknown as Developer[];
const developerById = new Map(allDevelopers.map(item => [item.id, item]));
const descriptions: Record<string, string> = catalogDescriptions;

const publicLinks = (links: Link[]) => sortLinks(links.filter(link => link.public !== false));
const linkItem = (link: Link): ExportItem => ({ text: link.label || platformName(link.platform), url: link.url });
const isSteam = (link: Link) => platformKey(link.platform) === 'steam';
const has = (link: Link, role: string) => (link.roles ?? []).includes(role);
const list = <T>(items: T[]) => (items.length ? items : null);
const changedOf = (record: { updatedAt?: string; createdAt?: string }) => record.updatedAt ?? record.createdAt ?? '';

// Which kind of a working link goes to which column: a store first, then the developer's own pages.
function linkColumn(link: Link) {
  if (has(link, 'distribution')) return isSteam(link) ? 'steam' : 'stores';
  if (has(link, 'official') || has(link, 'hub')) return 'official';
  if (has(link, 'community')) return 'community';
  if (has(link, 'support')) return 'support';
  return 'otherLinks';
}

function statementFields(rating: WarningRating | undefined) {
  return {
    severity: rating?.severity ? severityLabels[rating.severity] : null,
    balance: rating ? rating.balance : null,
    positivePoints: rating ? rating.positivePoints : null,
    negativePoints: rating ? rating.negativePoints : null,
    statements: list((rating?.rows ?? []).map(row => ({
      text: `${row.summary} (${row.points > 0 ? (row.assessment === 'positive' ? '+' : '−') + row.points : '0'})`,
      ...(row.sources[0]?.url ? { url: row.sources[0].url } : {}),
    }))),
  };
}

const materialItems = (subject: { gameId?: string; developerId?: string }) => {
  const { videos, articles } = materialsOf(subject);
  return list([...videos, ...articles].map(item => ({ text: `${item.title} — ${item.site}`, url: item.url })));
};
const resourceItems = (subject: { gameId?: string; developerId?: string }) => {
  const gravk = gravkPageOf(subject);
  return list([...resourcesOf(subject).map(item => ({ text: `${item.title} — ${item.site}`, url: item.url })),
    ...(gravk ? [{ text: 'GRAVK — gravk.com', url: gravk }] : [])]);
};

// Sections, in the order of the page.
const S = { main: 'Основне', languages: 'Мови й доступність', links: 'Посилання', ratings: 'Оцінки', statements: 'Твердження',
  descriptions: 'Описи й матеріали', images: 'Зображення', service: 'Службове' };

export const gameFields: ExportField[] = [
  { id: 'catalogId', label: 'ID у каталозі', section: S.main, origin: 'catalog', hint: 'Сталий ключ запису: за ним можна зіставляти вивантаження.' },
  { id: 'catalogPage', label: 'Сторінка в каталозі', section: S.main, origin: 'catalog', url: true },
  { id: 'title', label: 'Українська назва', section: S.main, origin: 'raw', core: true },
  { id: 'originalTitle', label: 'Оригінальна назва', section: S.main, origin: 'raw', core: true },
  { id: 'titleTranslation', label: 'Переклад назви', section: S.main, origin: 'catalog', hint: 'Неофіційний переклад для читачів.' },
  { id: 'synonyms', label: 'Синоніми', section: S.main, origin: 'catalog', hint: 'Інші назви гри для пошуку.' },
  { id: 'developers', label: 'Розробники', section: S.main, origin: 'raw', minimal: true },
  { id: 'developerPages', label: 'Розробники в каталозі', section: S.main, origin: 'catalog', url: true },
  { id: 'status', label: 'Статус', section: S.main, origin: 'raw', steam: true },
  { id: 'releaseDate', label: 'Дата виходу', section: S.main, origin: 'raw', steam: true },
  { id: 'releaseKind', label: 'Що вийшло', section: S.main, origin: 'raw', steam: true, hint: 'Повний реліз, версія 1.0 тощо.' },
  { id: 'firstKnown', label: 'Перші відомості', section: S.main, origin: 'raw' },
  { id: 'lastActivity', label: 'Остання активність', section: S.main, origin: 'raw' },
  { id: 'engine', label: 'Рушій', section: S.main, origin: 'raw', hint: 'Назва без версії: Unreal Engine, Ren\'Py.' },
  { id: 'engineVersion', label: 'Версія рушія', section: S.main, origin: 'raw', hint: 'Якщо відома: 4.27, 8.2, MZ.' },
  { id: 'tags', label: 'Теги', section: S.main, origin: 'catalog', hint: 'За словником каталогу.' },
  { id: 'content', label: 'Вміст', section: S.main, origin: 'catalog', hint: 'Класифікація каталогу: відверта чи еротична.' },
  { id: 'contentConfirmed', label: 'Вміст підтверджено', section: S.main, origin: 'catalog' },
  { id: 'trash', label: 'Треш', section: S.main, origin: 'catalog', hint: 'Позначка каталогу: гра зроблена абияк заради хайпу чи продажу.' },
  { id: 'ukLocalization', label: 'Українська локалізація', section: S.languages, origin: 'raw', steam: true },
  { id: 'kuliLocalization', label: 'КУЛІ: локалізація', section: S.languages, origin: 'raw', hint: 'Чия, що перекладено й як — за КУЛІ.' },
  { id: 'kuliPage', label: 'КУЛІ: сторінка', section: S.languages, origin: 'raw', url: true },
  { id: 'ruLocalization', label: 'Російська локалізація', section: S.languages, origin: 'raw', steam: true },
  { id: 'ruAccess', label: 'Росія: доступ', section: S.languages, origin: 'raw', hint: 'По кожній крамниці.' },
  { id: 'ruPurchase', label: 'Росія: придбання', section: S.languages, origin: 'raw', hint: 'По кожній крамниці.' },
  { id: 'steamAppId', label: 'Steam AppId', section: S.links, origin: 'raw', minimal: true },
  { id: 'steamPage', label: 'Steam', section: S.links, origin: 'raw', minimal: true, url: true },
  { id: 'stores', label: 'Інші крамниці', section: S.links, origin: 'raw', minimal: true },
  { id: 'official', label: 'Офіційні сторінки', section: S.links, origin: 'raw' },
  { id: 'community', label: 'Спільноти', section: S.links, origin: 'raw' },
  { id: 'support', label: 'Підтримка', section: S.links, origin: 'raw' },
  { id: 'otherLinks', label: 'Інші посилання', section: S.links, origin: 'raw' },
  { id: 'inactiveLinks', label: 'Неробочі посилання', section: S.links, origin: 'raw' },
  { id: 'ratingPercent', label: 'Оцінка, %', section: S.ratings, origin: 'catalog', hint: 'Середнє всіх джерел за кількістю оцінок.' },
  { id: 'ratingCount', label: 'Кількість оцінок', section: S.ratings, origin: 'catalog' },
  { id: 'ratingSources', label: 'Оцінки за джерелами', section: S.ratings, origin: 'raw' },
  { id: 'curatorReview', label: 'Відгук «Кривавого GameDev»', section: S.ratings, origin: 'raw', hint: 'Вид відгуку куратора Steam, його текст і посилання.' },
  { id: 'severity', label: 'Позначка застереження', section: S.statements, origin: 'catalog' },
  { id: 'balance', label: 'Баланс балів', section: S.statements, origin: 'catalog' },
  { id: 'positivePoints', label: 'Позитивні бали', section: S.statements, origin: 'catalog' },
  { id: 'negativePoints', label: 'Негативні бали', section: S.statements, origin: 'catalog' },
  { id: 'statements', label: 'Твердження', section: S.statements, origin: 'catalog', hint: 'Власні твердження запису: назва, бали й перше джерело. Бали вище враховують і пов\'язані записи.' },
  { id: 'catalogDescription', label: 'Опис каталогу', section: S.descriptions, origin: 'catalog' },
  { id: 'sourceDescriptions', label: 'Описи з джерел', section: S.descriptions, origin: 'raw', hint: 'Лише посилання: тексти належать розробникам.' },
  { id: 'materials', label: 'Матеріали про гру', section: S.descriptions, origin: 'catalog' },
  { id: 'resources', label: 'Неофіційні ресурси', section: S.descriptions, origin: 'catalog' },
  { id: 'gravk', label: 'GRAVK', section: S.links, origin: 'raw', url: true, hint: 'Сторінка на GRAVK — українському сервісі трекінгу ігор.' },
  { id: 'cover', label: 'Обкладинка', section: S.images, origin: 'raw' },
  { id: 'createdAt', label: 'Додано в каталог', section: S.service, origin: 'catalog' },
  { id: 'updatedAt', label: 'Змінено', section: S.service, origin: 'catalog', hint: 'Для оновлення лише нового.' },
];

function gameRow(game: Game): ExportRow {
  const titles = getGameTitles(game);
  const links = publicLinks(game.links);
  const working = activeLinks(links) as Link[];
  const column = (name: string) => list(working.filter(link => linkColumn(link) === name).map(linkItem));
  const steamLink = working.find(link => linkColumn(link) === 'steam');
  const appId = game.steam?.appId != null ? String(game.steam.appId) : null;
  const warnings = catalogWarnings.byGame.get(game.id);
  const uk = getUkrainianLocalization(game.localization.uk, warnings).status;
  const kuli = uk === 'available' ? kuliPageOf(game.id) : null;
  const rating = ratingOfGame(game as never);
  const linkById = new Map(links.map(link => [link.id, link]));
  const region = (key: 'access' | 'purchase') => list((game.regionalAvailability ?? []).flatMap(entry => {
    const link = linkById.get(entry.linkId);
    const status = entry.regions.ru[key];
    if (!link || link.inactive || status === 'not_collected') return [];
    return [{ text: `${link.label || platformName(link.platform)}: ${regionalStatusLabels[status] ?? status}`, ...(isSteam(link) ? { steam: true as const } : {}) }];
  }));
  const milestone = game.dates?.releaseMilestone;
  const review = curatorReviewOf(game);
  const cover = siteCoverCandidates(game.covers)[0];
  const tags = getGameDisplayTags(game.id);
  const own = game.developerIds.map(id => developerById.get(id)).filter((item): item is Developer => Boolean(item));
  const values = {
    catalogId: game.id,
    catalogPage: `/games/${game.slug}/`,
    title: game.title || null,
    originalTitle: game.originalTitle || null,
    titleTranslation: game.titleTranslation || titles.translation || null,
    synonyms: list(game.synonyms ?? []),
    developers: list(own.map(item => item.name)),
    developerPages: list(own.map(item => `/developers/${item.slug}/`)),
    status: releaseLabels[game.releaseStatus] ?? game.releaseStatus,
    releaseDate: milestone?.date ?? null,
    releaseKind: milestone ? dateKindLabels[milestone.kind] ?? milestone.kind : null,
    firstKnown: game.dates?.firstKnown?.date ?? null,
    lastActivity: game.dates?.lastActivity?.date ?? null,
    engine: engineName(game.engine),
    engineVersion: game.engineVersion?.trim() || null,
    tags: list(tags.map(tag => tag.label)),
    content: game.adultContent ? adultContentLabels[game.adultContent.level] ?? game.adultContent.level : null,
    contentConfirmed: game.adultContent ? !game.adultContent.unconfirmed : null,
    trash: game.trash === true,
    ukLocalization: availabilityLabels[uk] ?? uk,
    kuliLocalization: kuli?.summary ?? null,
    kuliPage: kuli?.url ?? null,
    ruLocalization: availabilityLabels[game.localization.ru ?? 'not_collected'] ?? game.localization.ru ?? null,
    ruAccess: region('access'),
    ruPurchase: region('purchase'),
    steamAppId: appId,
    steamPage: steamLink?.url ?? (appId ? `https://store.steampowered.com/app/${appId}/` : null),
    stores: column('stores'),
    official: column('official'),
    community: column('community'),
    support: column('support'),
    otherLinks: column('otherLinks'),
    inactiveLinks: list(links.filter(link => link.inactive).map(link => ({ ...linkItem(link), text: `${linkItem(link).text} (не працює з ${link.inactive!.since})` }))),
    // As on the page: below the minimum the overall figure says little and is not given.
    ratingPercent: rating?.overall && rating.overall.count >= ratingMinimum ? rating.overall.percent : null,
    ratingCount: rating?.overall?.count ?? null,
    // F95zone's rating has no address: its threads carry downloads.
    ratingSources: list((rating?.sources ?? []).map(item => ({
      text: `${item.label ?? platformName(item.source)}: ${item.text}`, ...(item.url ? { url: item.url } : {}),
      ...(item.source === 'steam' && !item.label ? { steam: true as const } : {}),
    }))),
    curatorReview: review ? [{
      text: `${curatorRatingLabels[review.rating]}${review.text ? `: ${review.text.replace(/\s+/g, ' ').trim()}` : ''}`,
      url: review.reviewUrl ?? review.sourceUrl,
    }] : null,
    ...statementFields(warnings),
    catalogDescription: Object.hasOwn(descriptions, game.id) ? descriptions[game.id] : null,
    sourceDescriptions: list((game.sourceDescriptions ?? []).flatMap(entry => {
      const link = linkById.get(entry.linkId);
      return link ? [{ ...linkItem(link), ...(isSteam(link) ? { steam: true as const } : {}) }] : [];
    })),
    materials: materialItems({ gameId: game.id }),
    resources: resourceItems({ gameId: game.id }),
    gravk: gravkPageOf({ gameId: game.id }),
    cover: cover ? [{ text: cover.source === 'local' ? 'Каталог' : platformName(cover.source), url: cover.url, ...(cover.source === 'steam' ? { steam: true as const } : {}) }] : null,
    createdAt: game.createdAt ?? null,
    updatedAt: game.updatedAt ?? null,
  };
  const ratingGroup = ratingGroupOf(rating);
  return {
    values,
    // What the catalog's search looks in, so that its «q» finds the same games here.
    search: [game.title, game.originalTitle, game.titleTranslation ?? '', ...(game.synonyms ?? []), ...own.map(item => item.name), ...tags.map(tag => tag.label), engineName(game.engine) ?? '', game.engine ?? '', game.engineVersion ?? '']
      .join(' ').toLocaleLowerCase('uk-UA'),
    hasSteam: Boolean(appId),
    changed: changedOf(game),
    facets: {
      status: [game.releaseStatus],
      adult: game.adultContent ? [game.adultContent.level] : [],
      adultCheck: [game.adultContent?.unconfirmed ? 'unconfirmed' : 'confirmed'],
      uk: [uk === 'available' || uk === 'unavailable' ? uk : 'not_collected'],
      engine: engineName(game.engine) ? [engineName(game.engine)!] : [],
      store: [...new Set(working.filter(link => has(link, 'distribution')).map(link => platformKey(link.platform)))],
      tag: tags.map(tag => tag.id),
      developer: game.developerIds,
      rating: [ratingGroup],
      curator: [review?.rating ?? 'none'],
      gravk: [gravkPageOf({ gameId: game.id }) ? 'yes' : 'no'],
      trash: [game.trash ? 'yes' : 'no'],
      steam: [appId ? 'yes' : 'no'],
      warnings: [warnings?.severity ?? 'none'],
    },
  };
}

export const developerFields: ExportField[] = [
  { id: 'catalogId', label: 'ID у каталозі', section: S.main, origin: 'catalog', hint: 'Сталий ключ запису: за ним можна зіставляти вивантаження.' },
  { id: 'catalogPage', label: 'Сторінка в каталозі', section: S.main, origin: 'catalog', url: true },
  { id: 'name', label: 'Назва', section: S.main, origin: 'raw', core: true },
  { id: 'aliases', label: 'Інші назви', section: S.main, origin: 'raw', minimal: true },
  { id: 'type', label: 'Тип', section: S.main, origin: 'raw' },
  { id: 'country', label: 'Країна', section: S.main, origin: 'raw' },
  { id: 'games', label: 'Ігри в каталозі', section: S.main, origin: 'catalog' },
  { id: 'gamePages', label: 'Сторінки ігор у каталозі', section: S.main, origin: 'catalog', url: true },
  { id: 'members', label: 'Учасники', section: S.main, origin: 'raw', hint: 'Для студії — її учасники з ролями.' },
  { id: 'teams', label: 'Студії й команди', section: S.main, origin: 'raw', hint: 'Для людини — команди, до яких вона входить.' },
  { id: 'stores', label: 'Крамниці', section: S.links, origin: 'raw', minimal: true },
  { id: 'official', label: 'Офіційні сторінки', section: S.links, origin: 'raw', minimal: true },
  { id: 'community', label: 'Спільноти', section: S.links, origin: 'raw' },
  { id: 'support', label: 'Підтримка', section: S.links, origin: 'raw' },
  { id: 'otherLinks', label: 'Інші посилання', section: S.links, origin: 'raw' },
  { id: 'inactiveLinks', label: 'Неробочі посилання', section: S.links, origin: 'raw' },
  { id: 'severity', label: 'Позначка застереження', section: S.statements, origin: 'catalog' },
  { id: 'balance', label: 'Баланс балів', section: S.statements, origin: 'catalog' },
  { id: 'positivePoints', label: 'Позитивні бали', section: S.statements, origin: 'catalog' },
  { id: 'negativePoints', label: 'Негативні бали', section: S.statements, origin: 'catalog' },
  { id: 'statements', label: 'Твердження', section: S.statements, origin: 'catalog', hint: 'Власні твердження запису: назва, бали й перше джерело. Бали вище враховують і пов\'язані записи.' },
  { id: 'materials', label: 'Матеріали про розробника', section: S.descriptions, origin: 'catalog' },
  { id: 'resources', label: 'Неофіційні ресурси', section: S.descriptions, origin: 'catalog' },
  { id: 'gravk', label: 'GRAVK', section: S.links, origin: 'raw', url: true, hint: 'Сторінка на GRAVK — українському сервісі трекінгу ігор.' },
  { id: 'avatar', label: 'Аватар', section: S.images, origin: 'raw', url: true },
  { id: 'createdAt', label: 'Додано в каталог', section: S.service, origin: 'catalog' },
  { id: 'updatedAt', label: 'Змінено', section: S.service, origin: 'catalog', hint: 'Для оновлення лише нового.' },
];

function memberName(item: { personId?: string; person?: { name: string } }) {
  return item.personId ? developerById.get(item.personId)?.name ?? null : item.person?.name ?? null;
}

function developerRow(developer: Developer): ExportRow {
  const links = publicLinks(developer.links);
  const working = activeLinks(links) as Link[];
  // A developer's Steam page lists its games; for developers it is a store like any other.
  const column = (name: string) => list(working.filter(link => (linkColumn(link) === 'steam' ? 'stores' : linkColumn(link)) === name).map(linkItem));
  const own = allGames.filter(game => game.developerIds.includes(developer.id));
  const warnings = catalogWarnings.byDeveloper.get(developer.id);
  const memberships = participation.memberships;
  const roles = (item: Parameters<typeof rolesText>[0]) => rolesText(item);
  const values = {
    catalogId: developer.id,
    catalogPage: `/developers/${developer.slug}/`,
    name: developer.name,
    aliases: list(developer.aliases.map(alias => alias.name)),
    type: developerTypeLabels[developer.type] ?? developer.type,
    country: developer.country || null,
    games: list(own.map(game => getGameTitles(game).primary)),
    gamePages: list(own.map(game => `/games/${game.slug}/`)),
    members: list(memberships.filter(item => item.organizationId === developer.id).flatMap(item => {
      const name = memberName(item);
      const text = roles(item);
      return name ? [text ? `${name} (${text})` : name] : [];
    })),
    teams: list(memberships.filter(item => item.personId === developer.id).flatMap(item => {
      const name = developerById.get(item.organizationId)?.name;
      const text = roles(item);
      return name ? [text ? `${name} (${text})` : name] : [];
    })),
    stores: column('stores'),
    official: column('official'),
    community: column('community'),
    support: column('support'),
    otherLinks: column('otherLinks'),
    inactiveLinks: list(links.filter(link => link.inactive).map(link => ({ ...linkItem(link), text: `${linkItem(link).text} (не працює з ${link.inactive!.since})` }))),
    ...statementFields(warnings),
    materials: materialItems({ developerId: developer.id }),
    resources: resourceItems({ developerId: developer.id }),
    gravk: gravkPageOf({ developerId: developer.id }),
    avatar: siteAvatarUrl(developer.avatar),
    createdAt: developer.createdAt ?? null,
    updatedAt: developer.updatedAt ?? null,
  };
  return {
    values,
    search: [developer.name, ...developer.aliases.map(alias => alias.name)].join(' ').toLocaleLowerCase('uk-UA'),
    hasSteam: false,
    changed: changedOf(developer),
    facets: {
      type: [developer.type],
      country: [developer.country],
      games: [own.length ? 'yes' : 'no'],
      gravk: [gravkPageOf({ developerId: developer.id }) ? 'yes' : 'no'],
      warnings: [warnings?.severity ?? 'none'],
    },
  };
}

/** Options of a filter group, with how many rows have each, in the given order (or by label) and without empty ones. */
function options(rows: ExportRow[], group: string, labels: Record<string, string>, ordered = true) {
  const counts = new Map<string, number>();
  for (const row of rows) for (const value of row.facets[group] ?? []) counts.set(value, (counts.get(value) ?? 0) + 1);
  const keys = ordered ? Object.keys(labels).filter(key => counts.has(key))
    : [...counts.keys()].sort((a, b) => (labels[a] ?? a).localeCompare(labels[b] ?? b, 'uk'));
  return keys.map(value => ({ value, label: labels[value] ?? value, count: counts.get(value)! }));
}

const warningLabels = { none: 'Без застережень', warning: severityLabels.warning, critical: severityLabels.critical };
const yesNo = (yes: string, no: string) => ({ yes, no });

export function exportEntities(): ExportEntity[] {
  const gameRows = allGames.map(gameRow);
  const engines = Object.fromEntries(gameRows.flatMap(row => row.facets.engine).map(value => [value, value]));
  const stores = Object.fromEntries(gameRows.flatMap(row => row.facets.store).map(value => [value, platformName(value)]));
  const tagLabels = Object.fromEntries(getAvailableTagDefinitions(allGames.map(game => game.id)).map(tag => [tag.id, tag.label]));
  const developerLabels = Object.fromEntries(allDevelopers.map(item => [item.id, item.name]));
  const ratingLabels = Object.fromEntries(Object.entries(ratingGroups).map(([key, label]) => [key, label]));
  const gameFilters: FilterGroup[] = [
    { id: 'status', label: 'Статус', options: options(gameRows, 'status', releaseLabels) },
    { id: 'adult', label: 'Вміст', options: options(gameRows, 'adult', adultContentLabels) },
    { id: 'adultCheck', label: 'Підтвердження вмісту', options: options(gameRows, 'adultCheck', { confirmed: 'Підтверджено', unconfirmed: adultUnconfirmedLabel }) },
    { id: 'uk', label: 'Українська локалізація', options: options(gameRows, 'uk', { available: 'Є', unavailable: 'Немає', not_collected: 'Не перевірено' }) },
    { id: 'steam', label: 'Сторінка в Steam', options: options(gameRows, 'steam', yesNo('Є', 'Немає')) },
    { id: 'store', label: 'Майданчики', options: options(gameRows, 'store', stores, false) },
    { id: 'engine', label: 'Рушій', options: options(gameRows, 'engine', engines, false) },
    { id: 'rating', label: 'Оцінки', options: options(gameRows, 'rating', ratingLabels) },
    { id: 'trash', label: 'Треш', options: options(gameRows, 'trash', { no: 'Без трешу', yes: 'Лише треш' }) },
    { id: 'curator', label: curatorName, options: options(gameRows, 'curator', curatorRatingLabels) },
    { id: 'gravk', label: 'GRAVK', options: options(gameRows, 'gravk', yesNo('Є сторінка', 'Немає сторінки')) },
    { id: 'warnings', label: 'Застереження', options: options(gameRows, 'warnings', warningLabels) },
    { id: 'tag', label: 'Теги', options: options(gameRows, 'tag', tagLabels, false), long: true },
    { id: 'developer', label: 'Розробники', options: options(gameRows, 'developer', developerLabels, false), long: true },
  ];
  const developerRows = allDevelopers.map(developerRow);
  const countries = Object.fromEntries(developerRows.flatMap(row => row.facets.country).map(value => [value, value]));
  const developerFilters: FilterGroup[] = [
    { id: 'type', label: 'Тип', options: options(developerRows, 'type', developerTypeLabels) },
    { id: 'country', label: 'Країна', options: options(developerRows, 'country', countries, false) },
    { id: 'games', label: 'Ігри в каталозі', options: options(developerRows, 'games', yesNo('Є', 'Немає')) },
    { id: 'gravk', label: 'GRAVK', options: options(developerRows, 'gravk', yesNo('Є сторінка', 'Немає сторінки')) },
    { id: 'warnings', label: 'Застереження', options: options(developerRows, 'warnings', warningLabels) },
  ];
  return [
    { key: 'games', label: 'Ігри', fields: gameFields, rows: gameRows, filters: gameFilters },
    { key: 'developers', label: 'Розробники', fields: developerFields, rows: developerRows, filters: developerFilters },
  ];
}
