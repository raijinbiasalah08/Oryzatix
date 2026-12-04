<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        if (getenv('ORYZATIX_RECORD_ROUTE_COVERAGE') !== '1') {
            return;
        }
        $this->app['events']->listen(\Illuminate\Foundation\Http\Events\RequestHandled::class, static function ($event) {
            $route = $event->request->route();
            if ($route && str_starts_with($route->uri(), 'api/v1')) {
                file_put_contents(base_path('outputs/benchmark-checks/api-requests.jsonl'), json_encode([
                    'route' => $route->uri(), 'method' => $event->request->method(), 'status' => $event->response->getStatusCode(),
                ])."\n", FILE_APPEND | LOCK_EX);
            }
        });
    }
}
