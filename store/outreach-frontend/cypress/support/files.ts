/** Choosing files on the page's real file inputs.
 *
 * Loose files go through cypress's own selectFile. A chosen folder cannot: selectFile cannot set
 * ``webkitRelativePath``, which is where the page reads each file's path from (files.ts withPaths).
 * So ``chooseFolder`` builds the File objects inside the page's window, defines
 * ``webkitRelativePath`` on each with Object.defineProperty, puts them in a DataTransfer, assigns
 * its FileList to the real ``<input webkitdirectory>`` and fires ``change``. From there the page's
 * own handler, planUpload and upload code run exactly as for an author who picked a folder.
 *
 * ``size`` fakes a large file without allocating it: the File reports that size (the page reads
 * ``file.size`` only to refuse files over the limit, which it does before anything is sent). */
import { mapPath, type ScenarioName } from '../fixtures/scenarios';

export interface Picked {
    /** The file's name (the last segment of its path). */
    name: string;
    /** Where it sits in the chosen folder, folder name first: results/faces/faces_z.nii.gz. */
    path?: string;
    /** A static file under cypress/fixtures/scenarios/<scenario>/maps/. */
    scenario?: ScenarioName;
    /** What to put in the file when there is no fixture for it. */
    contents?: string;
    /** Report this many bytes as the file's size. */
    size?: number;
}

/** The bytes of one picked file: its fixture, or its text contents. */
function bytesOf(file: Picked): Cypress.Chainable<BlobPart> {
    if (file.scenario) return cy.readFile(mapPath(file.scenario, file.name), null).then((buffer) => new Uint8Array(buffer as unknown as ArrayBuffer) as BlobPart);
    return cy.wrap((file.contents ?? 'x') as BlobPart, { log: false });
}

function fill(selector: string, files: Picked[], withPath: boolean) {
    const loaded: BlobPart[] = [];
    files.forEach((file) => bytesOf(file).then((bytes) => loaded.push(bytes)));
    cy.get(selector).then(($input) => {
        const input = $input[0] as HTMLInputElement;
        const win = input.ownerDocument.defaultView as Window & typeof globalThis;
        const transfer = new win.DataTransfer();
        files.forEach((file, at) => {
            const made = new win.File([loaded[at]], file.name, { type: '' });
            if (withPath) Object.defineProperty(made, 'webkitRelativePath', { value: file.path ?? file.name });
            if (file.size !== undefined) Object.defineProperty(made, 'size', { value: file.size });
            transfer.items.add(made);
        });
        input.files = transfer.files;
        input.dispatchEvent(new win.Event('change', { bubbles: true }));
    });
}

/** Fill the "Choose a folder" input (``input[webkitdirectory]``) with these files and their paths. */
export const chooseFolder = (files: Picked[]) => fill('input[webkitdirectory]', files, true);

/** Fill the "choose files" input with files that have no path, as dropped or picked loose files do,
 * with fake sizes where given. Use ``selectLoose`` for ordinary files. */
export const chooseLoose = (files: Picked[]) => fill('input[type=file]:not([webkitdirectory])', files, false);

/** Pick loose fixture files with cypress's own selectFile. */
export function selectLoose(files: Picked[]) {
    const loaded: { contents: Buffer; fileName: string }[] = [];
    files.forEach((file) =>
        file.scenario
            ? cy.readFile(mapPath(file.scenario, file.name), null).then((contents) => loaded.push({ contents: contents as unknown as Buffer, fileName: file.name }))
            : cy.then(() => loaded.push({ contents: Cypress.Buffer.from(file.contents ?? 'x') as unknown as Buffer, fileName: file.name }))
    );
    cy.get('input[type=file]:not([webkitdirectory])').then(($input) => cy.wrap($input).selectFile(loaded, { force: true }));
}
