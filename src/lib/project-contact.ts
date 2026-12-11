// The project's contact for feedback and rights holders: its public Telegram link, until there is a contact page.
import projectLinks from '../data/project-links.json' with { type: 'json' };

export const projectContact = projectLinks.find(
  (link) => link.public && link.platform.toLowerCase() === 'telegram',
) ?? null;

/** The project's public source repository (GitHub), when it is listed in project-links.json as public. */
export const projectRepository = projectLinks.find(
  (link) => link.public && link.platform.toLowerCase() === 'github',
) ?? null;
