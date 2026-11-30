'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const subscribe = () => () => undefined;

/** Scelta del tema: chiaro, scuro o quello del sistema. */
export function ThemeToggle() {
  const { theme, setTheme, resolvedTheme } = useTheme();
  // Il tema è noto solo nel browser: prima dell'idratazione si mostra un'icona neutra.
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const Icon = !mounted ? Monitor : resolvedTheme === 'dark' ? Moon : Sun;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Tema dell'interfaccia" className="size-8 text-muted-foreground">
          <Icon className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={mounted ? (theme ?? 'system') : 'system'} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light">Chiaro</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">Scuro</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">Come il sistema</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
