// Hook de estado de conexão — ouve os eventos nativos 'online'/'offline' do browser.
// Usado para decidir quando mostrar cache local em vez de dados remotos.
import { useEffect, useState } from 'react';

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const aoLigar = () => setIsOnline(true);
    const aoDesligar = () => setIsOnline(false);

    window.addEventListener('online', aoLigar);
    window.addEventListener('offline', aoDesligar);

    return () => {
      window.removeEventListener('online', aoLigar);
      window.removeEventListener('offline', aoDesligar);
    };
  }, []);

  return isOnline;
}
