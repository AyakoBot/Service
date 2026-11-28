import { MenuAction } from '../Classes/Routes.js';

export enum MenuPath {
 Delete = 'delete',
 Moderate = 'moderate',
 Report = 'report',
}

export const menuPath = (author: boolean, reviewer: boolean): MenuPath => {
 if (author) return MenuPath.Delete;

 return reviewer ? MenuPath.Moderate : MenuPath.Report;
};

const pathActions = (revealable: boolean): Record<MenuPath, MenuAction[]> => ({
 [MenuPath.Delete]: [MenuAction.Delete],
 [MenuPath.Moderate]: [
  MenuAction.Ban,
  MenuAction.Report,
  ...(revealable ? [MenuAction.Reveal] : []),
 ],
 [MenuPath.Report]: [MenuAction.Report],
});

export const pickerActions = (
 path: MenuPath,
 revealable: boolean,
 withReply: boolean,
): MenuAction[] => [...(withReply ? [MenuAction.Reply] : []), ...pathActions(revealable)[path]];

/* eslint-disable @typescript-eslint/naming-convention */
interface ComponentNode {
 custom_id?: unknown;
 components?: unknown;
 accessory?: unknown;
}
/* eslint-enable @typescript-eslint/naming-convention */

export const carriesButton = (node: unknown, customId: string): boolean => {
 if (Array.isArray(node)) return node.some((child) => carriesButton(child, customId));
 if (!node || typeof node !== 'object') return false;

 const { custom_id: id, components, accessory } = node as ComponentNode;

 return (
  id === customId || carriesButton(components, customId) || carriesButton(accessory, customId)
 );
};
