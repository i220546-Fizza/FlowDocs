import { themes, type Theme } from '@flowdocs/design-tokens';
import { useColorScheme } from 'react-native';

export function useTheme(): Theme {
  return themes[useColorScheme() === 'dark' ? 'dark' : 'light'];
}
