export const pathKey = (path: string[]): string => path.join(' ');

export const pathOf = (fullName: string): string[] => fullName.split(' ');

export const fullNameOf = (path: string[]): string => path.join(' ');
