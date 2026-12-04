const AREA_MAPPINGS = [
  {
    keywords: ['dubai marina', 'marina'],
    area: 'Dubai Marina'
  },
  {
    keywords: ['downtown', 'burj khalifa'],
    area: 'Downtown'
  },
  {
    keywords: ['jumeirah', 'jumeira'],
    area: 'Jumeirah'
  }
];

function detectAreaFromAddress(address, currentZone = '') {
  try {
    if (!address || typeof address !== 'string') {
      return currentZone || '';
    }

    const normalizedAddress = address.toLowerCase().trim();

    for (const mapping of AREA_MAPPINGS) {
      if (!mapping || !mapping.keywords || !Array.isArray(mapping.keywords)) {
        console.warn('Invalid area mapping found:', mapping);
        continue;
      }
      
      for (const keyword of mapping.keywords) {
        if (keyword && typeof keyword === 'string' && normalizedAddress.includes(keyword.toLowerCase())) {
          console.log(`📍 Area detected: "${mapping.area}" from keyword "${keyword}" in address: "${address}"`);
          return mapping.area;
        }
      }
    }

    console.log(`📍 No area match found in address: "${address}", keeping current zone: "${currentZone}"`);
    return currentZone || '';
  } catch (error) {
    console.error('Error in detectAreaFromAddress:', error);
    return currentZone || '';
  }
}

export { AREA_MAPPINGS, detectAreaFromAddress };
