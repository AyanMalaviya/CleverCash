import { resolveDeepLinkHref } from '../navigation/deepLinks';

export async function redirectSystemPath({ path }: { path: string; initial: boolean }) {
    return resolveDeepLinkHref(path);
}
