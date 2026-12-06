<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class RiceScan extends Model
{
    use HasFactory;

    protected $table = 'scans';

    protected $fillable = [
        'user_id',
        'image_path',
        'image_data',
        'disease_name',
        'scientific_name',
        'confidence',
        'severity',
        'severity_source',
        'severity_percentage',
        'notes',
        'treatment_recommendation',
    ];

    protected function casts(): array
    {
        return [
            'confidence' => 'decimal:2',
            'severity_percentage' => 'float',
            'treatment_recommendation' => 'array',
        ];
    }

    /** Healthy, a level someone or the model recorded, or "unassessed". Never guesses a level. */
    public function recordedSeverity(): string
    {
        if ($this->severity === 'healthy') {
            return 'healthy';
        }
        $recorded = in_array($this->severity, ['mild', 'moderate', 'severe'], true)
            && in_array($this->severity_source, ['user_assessed', 'model_estimated', 'expert_validated'], true);

        return $recorded ? $this->severity : 'unassessed';
    }

    public function recordedSeverityStatus(): string
    {
        return match ($this->recordedSeverity()) {
            'healthy' => 'not_applicable',
            'unassessed' => 'unassessed',
            default => $this->severity_source,
        };
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
