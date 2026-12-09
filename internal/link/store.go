package link

import "context"

type Store interface {
	Create(ctx context.Context, url, code string) (Link, error)
	GetAndCount(ctx context.Context, code string) (Link, error)
	Update(ctx context.Context, code, url string) (Link, error)
	Delete(ctx context.Context, code string) error
	Stats(ctx context.Context, code string) (Link, error)
}
