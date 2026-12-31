import '@testing-library/jest-dom';

// jsdom has no geolocation error type; browsers do
if (!('GeolocationPositionError' in globalThis)) {
    Object.assign(globalThis, {
        GeolocationPositionError: { PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 },
    });
}
