/**
 * The page was opened for certain stickers („Sticker drucken“ in a folder, after adding titles): exactly these stay
 * chosen. Folders that are new on the card count as seen then and are not added (newFolders.ts). A module of its own,
 * so the shelf can set it before the sticker page is loaded.
 */
export const asked: { /** For this card (catalog id) */ card: string | undefined } = { card: undefined };
