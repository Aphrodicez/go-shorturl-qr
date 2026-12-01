import { Routes } from '@angular/router';
import { Home } from './pages/home/home';
import { LinkDetail } from './pages/link-detail/link-detail';
import { NotFound } from './pages/not-found/not-found';
import { Redirect } from './pages/redirect/redirect';

export const routes: Routes = [
  { path: '', component: Home },
  { path: 'links/:code', component: LinkDetail },
  { path: ':code', component: Redirect },
  { path: '**', component: NotFound },
];
