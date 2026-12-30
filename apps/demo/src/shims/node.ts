/** 只有伺服器用得到的 Node 模組與套件。展示版不會走到，叫到就報錯 */
const no = (n: string) => () => { throw new Error('展示版沒有 ' + n); };
export const mkdir = no('mkdir'), readFile = no('readFile'), writeFile = no('writeFile');
export const existsSync = () => false, readdirSync = () => [] as string[], isIP = () => 0, fileURLToPath = (s: string) => s;
export const resolve = (...p: string[]) => p.join('/'), join = resolve, basename = (p: string) => p.split('/').pop()!, dirname = (p: string) => p;
const quiet = { info() {}, warn() {}, error() {} };
export default Object.assign(() => quiet, { resolve, join, basename, dirname });
