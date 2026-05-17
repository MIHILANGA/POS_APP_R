const mockNetInfoFetch = jest.fn();
const mockGetCurrentLocation = jest.fn();

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    fetch: (...args: any[]) => mockNetInfoFetch(...args),
  },
}));

jest.mock('../../services/UniversalLocationService', () => ({
  __esModule: true,
  universalLocationService: {
    getCurrentLocation: (...args: any[]) => mockGetCurrentLocation(...args),
    getCurrentLocationForValidation: (...args: any[]) => mockGetCurrentLocation(...args),
    getCurrentLocationForRegistration: (...args: any[]) => mockGetCurrentLocation(...args),
  },
  default: {
    getCurrentLocation: (...args: any[]) => mockGetCurrentLocation(...args),
    getCurrentLocationForValidation: (...args: any[]) => mockGetCurrentLocation(...args),
    getCurrentLocationForRegistration: (...args: any[]) => mockGetCurrentLocation(...args),
  },
}));

import {
  parseGoogleMapsUrl,
  parseStoredAccuracy,
  validateCustomerLocation,
} from '../LocationValidator';

describe('LocationValidator - parseGoogleMapsUrl', () => {
  const expectedCoords = {
    latitude: 7.493073,
    longitude: 80.3546607,
  };

  describe('Format 1: App-generated format (?q=)', () => {
    it('should parse https://www.google.com/maps?q=LAT,LNG', () => {
      const url = 'https://www.google.com/maps?q=7.493073,80.3546607';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(expectedCoords.latitude, 6);
      expect(result?.longitude).toBeCloseTo(expectedCoords.longitude, 6);
    });

    it('should parse https://maps.google.com/?q=LAT,LNG', () => {
      const url = 'https://maps.google.com/?q=7.493073,80.3546607';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(expectedCoords.latitude, 6);
      expect(result?.longitude).toBeCloseTo(expectedCoords.longitude, 6);
    });
  });

  describe('Format 2: Odoo backend place URLs (/@)', () => {
    it('should parse place URL with /@LAT,LNG format', () => {
      const url = 'https://www.google.com/maps/place/Ceylon+Ceramic/@7.493073,80.3546607,86m/data=!3m1!1e3';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(expectedCoords.latitude, 6);
      expect(result?.longitude).toBeCloseTo(expectedCoords.longitude, 6);
    });

    it('should parse complex place URL from Odoo', () => {
      const url = 'https://www.google.com/maps/place/Ceylon+Ceramic/@7.4928352,80.3548813,86m/data=!3m1!1e3!4m6!3m5!1s0x3ae33a1a9f150ce3:0xd658ee802a16818a!8m2!3d7.4930113!4d80.355028!16s%2Fg%2F11b8_r82cr?entry=ttu&g_ep=EgoyMDI1MTIwOS4wIKXMDSoASAFQAw%3D%3D';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(7.4928352, 6);
      expect(result?.longitude).toBeCloseTo(80.3548813, 6);
    });

    it('should parse /maps/@ format', () => {
      const url = 'https://www.google.com/maps/@7.493073,80.3546607,15z';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(expectedCoords.latitude, 6);
      expect(result?.longitude).toBeCloseTo(expectedCoords.longitude, 6);
    });
  });

  describe('Format 3: Direct coordinates', () => {
    it('should parse direct LAT,LNG format', () => {
      const coords = '7.493073,80.3546607';
      const result = parseGoogleMapsUrl(coords);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(expectedCoords.latitude, 6);
      expect(result?.longitude).toBeCloseTo(expectedCoords.longitude, 6);
    });

    it('should parse direct LAT, LNG format with space', () => {
      const coords = '7.493073, 80.3546607';
      const result = parseGoogleMapsUrl(coords);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(expectedCoords.latitude, 6);
      expect(result?.longitude).toBeCloseTo(expectedCoords.longitude, 6);
    });
  });

  describe('Format 4: Negative coordinates (edge cases)', () => {
    it('should parse negative latitude', () => {
      const url = 'https://www.google.com/maps?q=-33.8688,151.2093';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(-33.8688, 4);
      expect(result?.longitude).toBeCloseTo(151.2093, 4);
    });

    it('should parse negative longitude', () => {
      const url = 'https://www.google.com/maps?q=40.7128,-74.0060';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(40.7128, 4);
      expect(result?.longitude).toBeCloseTo(-74.0060, 4);
    });

    it('should parse both negative coordinates', () => {
      const url = 'https://www.google.com/maps?q=-33.8688,-70.6693';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(-33.8688, 4);
      expect(result?.longitude).toBeCloseTo(-70.6693, 4);
    });
  });

  describe('Unsupported formats', () => {
    it('should return null for short links (goo.gl)', () => {
      const url = 'https://maps.app.goo.gl/roTjiNJ6U6FsEp4Y7';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).toBeNull();
    });

    it('should return null for invalid URL', () => {
      const url = 'https://www.google.com/not-a-map-url';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).toBeNull();
    });

    it('should return null for empty string', () => {
      const result = parseGoogleMapsUrl('');
      expect(result).toBeNull();
    });

    it('should return null for invalid coordinates', () => {
      const url = 'https://www.google.com/maps?q=invalid,coords';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).toBeNull();
    });
  });

  describe('Edge cases', () => {
    it('should handle URLs with extra parameters', () => {
      const url = 'https://www.google.com/maps?q=7.493073,80.3546607&extra=param&another=value';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(expectedCoords.latitude, 6);
      expect(result?.longitude).toBeCloseTo(expectedCoords.longitude, 6);
    });

    it('should handle URLs with fragments', () => {
      const url = 'https://www.google.com/maps?q=7.493073,80.3546607#fragment';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(expectedCoords.latitude, 6);
      expect(result?.longitude).toBeCloseTo(expectedCoords.longitude, 6);
    });

    it('should handle whitespace in input', () => {
      const url = '  https://www.google.com/maps?q=7.493073,80.3546607  ';
      const result = parseGoogleMapsUrl(url);
      
      expect(result).not.toBeNull();
      expect(result?.latitude).toBeCloseTo(expectedCoords.latitude, 6);
      expect(result?.longitude).toBeCloseTo(expectedCoords.longitude, 6);
    });
  });
});

describe('LocationValidator - parseStoredAccuracy', () => {
  it('should parse acc= from google maps URL', () => {
    expect(
      parseStoredAccuracy('https://www.google.com/maps?q=7.49,80.35&acc=25'),
    ).toBe(25);
  });

  it('should return undefined when acc is missing', () => {
    expect(parseStoredAccuracy('https://www.google.com/maps?q=7.49,80.35')).toBeUndefined();
  });
});

describe('LocationValidator - validateCustomerLocation', () => {
  beforeEach(() => {
    mockNetInfoFetch.mockResolvedValue({ isConnected: true });
    mockGetCurrentLocation.mockReset();
  });

  it('should validate when the current location is within range', async () => {
    mockGetCurrentLocation.mockResolvedValue({
      success: true,
      coords: {
        latitude: 7.4931,
        longitude: 80.3547,
        accuracy: 12,
      },
    });

    const result = await validateCustomerLocation(
      'https://www.google.com/maps?q=7.493073,80.3546607',
      100,
    );

    expect(result.isValid).toBe(true);
    expect(result.distance).toBeLessThan(100);
  });

  it('should use stored accuracy to widen validation radius', async () => {
    mockGetCurrentLocation.mockResolvedValue({
      success: true,
      coords: {
        latitude: 7.4931,
        longitude: 80.3547,
        accuracy: 40,
      },
    });

    const result = await validateCustomerLocation(
      'https://www.google.com/maps?q=7.493073,80.3546607&acc=80',
      50,
    );

    expect(result.isValid).toBe(true);
    expect(result.distance).toBeLessThan(90);
  });

  it('should return a location error when GPS capture fails', async () => {
    mockGetCurrentLocation.mockResolvedValue({
      success: false,
      error: 'Unable to get location after all attempts.',
    });

    const result = await validateCustomerLocation(
      'https://www.google.com/maps?q=7.493073,80.3546607',
      100,
    );

    expect(result.isValid).toBe(false);
    expect(result.error).toContain('Unable to get your current location');
  });
});
