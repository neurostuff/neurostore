/**
 * A request body as JSON. A project PUT is gzipped (src/api/gzipRequest.ts), and cy.intercept hands its
 * body over as an ArrayBuffer; a JSON body comes parsed or as a string.
 */
export const parseRequestJson = async <T = unknown>(body: unknown): Promise<T> => {
    if (typeof body === 'string') return JSON.parse(body) as T;
    // the body comes from Cypress's window, so `instanceof ArrayBuffer` in the spec's is false
    if (Object.prototype.toString.call(body) !== '[object ArrayBuffer]') return body as T;
    const bytes = new Uint8Array(body as ArrayBuffer);
    let stream = new Blob([bytes]).stream();
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) stream = stream.pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(stream).text()) as T;
};

/** `parseRequestJson` as a Cypress chain. */
export const requestJson = <T = unknown>(body: unknown): Cypress.Chainable<T> =>
    cy.wrap(parseRequestJson<T>(body), { log: false }) as unknown as Cypress.Chainable<T>;
