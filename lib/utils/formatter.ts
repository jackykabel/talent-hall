export const formatPrivateKey = (key: string) => {
    // Remove any existing \n or line breaks first
    const cleanKey = key.replace(/\\n/g, '')
      .replace(/\n/g, '')
      .replace(/\r/g, '')
      .trim();
    
    // Split the key into chunks and add proper line breaks
    const header = '-----BEGIN PRIVATE KEY-----\n';
    const footer = '\n-----END PRIVATE KEY-----\n';
    const keyBody = cleanKey
      .replace(header, '')
      .replace(footer, '')
      .replace(/\s/g, '');
  
    return `${header}${keyBody}${footer}`;
  };