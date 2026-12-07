export { deliver, type OutboundMessage } from "./deliver";
export { upsertDestination, webInbox, getDestination, teamsDestinations, WEB_INBOX_ADDRESS } from "./destinations";
export { clearWebInbox, listWebInbox, type InboxItem } from "./inbox";
export { shareMessage, shareTargets, type ShareTarget, type ShareTargets } from "./share";
export { isValidEmail, EmailNotConfiguredError } from "./email";
