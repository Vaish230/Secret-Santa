export const totalUnreadMessages = (unread: Array<{ count: number }>): number =>
  unread.reduce((total, entry) => total + entry.count, 0);

export const shouldShowNewChatToast = (previous: number | null, current: number, chatIsOpen: boolean): boolean =>
  previous !== null && current > previous && !chatIsOpen;
