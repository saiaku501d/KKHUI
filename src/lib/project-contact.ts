// The project's contact for feedback and rights holders: its public Telegram link, until there is a contact page.
import projectLinks from '../data/project-links.json';

export const projectContact = projectLinks.find(
  (link) => link.public && link.platform.toLowerCase() === 'telegram',
) ?? null;
