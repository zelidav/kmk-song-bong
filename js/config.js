/* Where the gated data lives. The service answers only to a valid key. */
window.KMK_API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'http://localhost:8080' : 'https://kmk-song-bong-804083036164.us-east1.run.app';
