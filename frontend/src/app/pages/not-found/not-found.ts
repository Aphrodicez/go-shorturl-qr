import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  imports: [RouterLink],
  selector: 'app-not-found',
  template: `
    <section class="panel">
      <h1>Page not found</h1>
      <p>There is nothing at this address.</p>
      <a class="btn" routerLink="/">Back to home</a>
    </section>
  `,
})
export class NotFound {}
