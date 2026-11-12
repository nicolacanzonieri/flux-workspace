/**
 * @object FluxGemini
 * @description Directly launches Google Gemini in a standalone companion window
 * positioned alongside Flux Workspace.
 */
const FluxGemini = {
    url: 'https://gemini.google.com',

    open() {
        const w = 540;
        const h = Math.min(window.screen.availHeight || 840, 840);
        const left = Math.max(0, (window.screenX || 0) + (window.outerWidth || 800) - w);
        const top = Math.max(0, window.screenY || 0);
        const features = `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes,status=no,toolbar=no,menubar=no`;
        window.open(this.url, 'FluxGeminiCompanion', features);
    }
};

window.FluxGemini = FluxGemini;
